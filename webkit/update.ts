import { fetchDotaStats, fetchOpenDotaStats, fetchStratzQuery } from "./api";
import { buildExpandedQuery } from "./expanded-query";
import { buildActivityFromDates } from "./activity";
import { buildHeroesHtml } from "./heroes";
import { buildRecentMatchesHtml } from "./recent";
import { buildTeammatesHtml } from "./teammates";
import { buildFallbackWidgetHtml, buildWidgetHtml } from "./widget";
import { ICONS } from "./icons";
import { renderTemplate, TEMPLATES } from "./template";
import type { TeammateStat } from "./types";

function showLoadError(element: Element, message: string, retry: () => void) {
  const text = document.createElement("span");
  text.textContent = message;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "dotastats-retry";
  button.textContent = "Retry";
  button.addEventListener("click", () => {
    button.disabled = true;
    retry();
  }, { once: true });
  element.replaceChildren(text, button);
}

export async function updateWidget(container: Element, steamId: string) {
  container.innerHTML = TEMPLATES.skeleton;

  let primaryDone = false;
  let fallbackPromise: ReturnType<typeof fetchOpenDotaStats> | undefined;
  const fallbackTimer = setTimeout(() => {
    if (primaryDone) return;
    fallbackPromise = fetchOpenDotaStats(steamId);
    void fallbackPromise.then(fallback => {
      if (primaryDone || !fallback || !container.isConnected) return;
      container.innerHTML = buildFallbackWidgetHtml(fallback);
      const notice = container.querySelector(".dotastats-fallback-notice");
      if (notice) notice.textContent = "Loading STRATZ details · via OpenDota";
    });
  }, 1800);

  const stats = await fetchDotaStats(steamId);
  primaryDone = true;
  clearTimeout(fallbackTimer);
  if (!container.isConnected) return;
  if (!stats) {
    const fallback = await (fallbackPromise ?? fetchOpenDotaStats(steamId));
    if (!container.isConnected) return;
    if (fallback) {
      container.innerHTML = buildFallbackWidgetHtml(fallback);
    } else {
      container.innerHTML = TEMPLATES.errorWidget;
    }
    return;
  }
  container.innerHTML = buildWidgetHtml(stats, steamId);
  wireWidgetInteractions(container, steamId);

  if (!stats.isPrivate) {
    const heroEl = container.querySelector(`#dotastats-heroes-${steamId}`);
    if (heroEl) heroEl.outerHTML = buildHeroesHtml(stats.topHeroes, steamId);


    const loadedMore = new Set<string>();
    (window as any).__dotastats_load_more = async (id: string) => {
      if (loadedMore.has(id)) return;
      loadedMore.add(id);

      let detailsLoading = false;
      const loadDetails = async () => {
        if (detailsLoading) return;
        detailsLoading = true;
        const retry = () => void loadDetails();
        try {
          const yearStart = Math.floor(new Date(new Date().getFullYear(), 0, 1).getTime() / 1000);
          const result = await fetchStratzQuery(buildExpandedQuery(steamId, yearStart));
          const player = result?.data?.player;
          if (!player) throw new Error("STRATZ details unavailable");
          if (!container.isConnected) return;

          const recentEl = container.querySelector(`#dotastats-recent-${steamId}`);
          const tmEl = container.querySelector(`#dotastats-teammates-${steamId}`);
          const roleEl = container.querySelector(`#dotastats-role-${steamId}`);
          const actEl = container.querySelector(`#dotastats-activity-${steamId}`);

          if (recentEl && Array.isArray(player.m0)) {
            const recent5 = player.m0.slice(0, 5).map((match: any) => {
              const me = (match.players ?? []).find((p: any) => String(p.steamAccountId) === String(steamId));
              if (!me) return null;
              const win = (me.isRadiant && match.didRadiantWin) || (!me.isRadiant && !match.didRadiantWin);
              return { win, heroShortName: stats.heroMap[me.heroId]?.shortName ?? "" };
            }).filter(Boolean) as { win: boolean; heroShortName: string }[];
            const html = buildRecentMatchesHtml(recent5, steamId);
            if (html) recentEl.outerHTML = html;
            else recentEl.textContent = "No recent matches";
          } else if (recentEl) {
            showLoadError(recentEl, "Could not load recent matches", retry);
          }

          const roleNames: Record<number, string> = { 1: "Carry", 2: "Mid", 3: "Offlane", 4: "Soft Support", 5: "Hard Support" };
          const roleIcons: Record<number, string> = {
            1: ICONS.roleCarry, 2: ICONS.roleMid, 3: ICONS.roleOfflane,
            4: ICONS.roleSoftSupport, 5: ICONS.roleHardSupport,
          };
          const laneMap: Record<string, number> = {
            SAFE_LANE: 1, MID_LANE: 2, OFF_LANE: 3, JUNGLE: 4, ROAMING: 5,
            "1": 1, "2": 2, "3": 3, "4": 4, "5": 5,
          };
          if (roleEl && Array.isArray(player.roles)) {
            const counts: Record<number, number> = {};
            for (const group of player.roles) {
              const lane = laneMap[String(group.lane ?? "").toUpperCase()] ?? 0;
              if (lane) counts[lane] = (counts[lane] ?? 0) + (group.matchCount ?? 0);
            }
            const role = Number(Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
            if (role) roleEl.innerHTML = renderTemplate(TEMPLATES.role, {
              roleIcon: roleIcons[role] ?? "", mainRole: role, roleName: roleNames[role] ?? "",
            });
            else roleEl.textContent = "—";
          } else if (roleEl) {
            showLoadError(roleEl, "Could not load role", retry);
          }

          if (actEl && Array.isArray(player.activity)) {
            const count = player.activity.reduce((sum: number, group: any) => sum + (group.matchCount ?? 0), 0);
            actEl.outerHTML = buildActivityFromDates(count, steamId);
          } else if (actEl) {
            showLoadError(actEl, "Could not load activity", retry);
          }

          if (tmEl) {
            const pages = Array.from({ length: 10 }, (_, i) => player[`m${i * 100}`]);
            if (!pages.every(Array.isArray)) {
              showLoadError(tmEl, "Could not load teammates", retry);
              return;
            }
            const teammates: Record<string, { name: string; avatar: string | null; isPrivate: boolean; count: number; wins: number }> = {};
            for (const match of pages.flat()) {
              const players: any[] = match.players ?? [];
              const me = players.find(p => String(p.steamAccountId) === String(steamId));
              if (!me) continue;
              const won = (me.isRadiant && match.didRadiantWin) || (!me.isRadiant && !match.didRadiantWin);
              for (const player of players) {
                if (String(player.steamAccountId) === String(steamId) || player.isRadiant !== me.isRadiant || !player.steamAccountId) continue;
                const id = String(player.steamAccountId);
                if (!teammates[id]) teammates[id] = {
                  name: player.steamAccount?.name ?? "Unknown",
                  avatar: player.steamAccount?.avatar ?? null,
                  isPrivate: player.steamAccount?.isAnonymous ?? false,
                  count: 0, wins: 0,
                };
                teammates[id].count++;
                if (won) teammates[id].wins++;
              }
            }
            const topTeammates: TeammateStat[] = Object.entries(teammates)
              .sort((a, b) => b[1].count - a[1].count)
              .slice(0, 3)
              .map(([id, t]) => ({
                steamAccountId: Number(id), name: t.name, avatar: t.avatar,
                matchCount: t.count, winCount: t.wins, isPrivate: t.isPrivate,
              }));
            tmEl.innerHTML = buildTeammatesHtml(topTeammates) || TEMPLATES.noData;
          }
        } catch (error) {
          console.error("[dotastats] details error", error);
          const sections = [
            [`#dotastats-recent-${steamId}`, "Could not load recent matches"],
            [`#dotastats-teammates-${steamId}`, "Could not load teammates"],
            [`#dotastats-role-${steamId}`, "Could not load role"],
            [`#dotastats-activity-${steamId}`, "Could not load activity"],
          ];
          for (const [selector, message] of sections) {
            const element = container.querySelector(selector);
            if (element) showLoadError(element, message, retry);
          }
        } finally {
          detailsLoading = false;
        }
      };
      await loadDetails();
    };
  }
}

function wireWidgetInteractions(container: Element, steamId: string) {
  const expandBtn = container.querySelector<HTMLElement>(`#dotastats-expand-btn-${steamId}`);
  const expandPanel = container.querySelector<HTMLElement>(`#dotastats-expand-${steamId}`);
  const arrow = container.querySelector<HTMLElement>(`#dotastats-arrow-${steamId}`);
  if (!expandBtn || !expandPanel || !arrow) return;

  expandBtn.addEventListener("click", () => {
    if (expandPanel.style.display === "none" || !expandPanel.style.display) {
      expandPanel.style.display = "block";
      arrow.style.transform = "rotate(180deg)";
      if ((window as any).__dotastats_load_more) (window as any).__dotastats_load_more(steamId);
    } else {
      expandPanel.style.display = "none";
      arrow.style.transform = "rotate(0deg)";
    }
  });
}
