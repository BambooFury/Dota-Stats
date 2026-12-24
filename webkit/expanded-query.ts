export function buildExpandedQuery(steamId: string, yearStart: number): string {
  const fields = `didRadiantWin players {
    steamAccountId isRadiant heroId steamAccount { name avatar isAnonymous }
  }`;
  const pages = Array.from({ length: 10 }, (_, i) => {
    const skip = i * 100;
    return `m${skip}: matches(request: { take: 100, skip: ${skip} }) { ${fields} }`;
  }).join(" ");

  return `{ player(steamAccountId: ${steamId}) {
    ${pages}
    roles: matchesGroupBy(request: { groupBy: LANE, playerList: SINGLE, take: 50000 }) {
      ... on MatchGroupByLaneType { lane matchCount }
    }
    activity: matchesGroupBy(request: { groupBy: HERO, playerList: SINGLE, startDateTime: ${yearStart}, take: 50000 }) {
      ... on MatchGroupByHeroType { matchCount }
    }
  } }`;
}
