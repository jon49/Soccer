import { definePage, type PageProps } from "../app/page.js";
import { navigate } from "../app/router.js";
import type { Life } from "../app/runtime.js";

// /web/ goes on to the Teams page.
async function load() {
  return {};
}

function Index(_props: PageProps<{}>, { onMount }: Life) {
  onMount(() => {
    navigate("/web/teams", { replace: true });
  });

  return <p>Welcome to soccer tracking!</p>;
}

export default definePage({
  load,
  title() {
    return "Home";
  },
  view: Index,
});
