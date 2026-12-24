import worker from "../lib/stratz.js";

export default {
  fetch(request) {
    return worker.fetch(request, process.env);
  },
};
