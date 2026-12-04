import { Page } from "../app/page.js";
import { navigate } from "../app/router.js";

// /web/ goes on to the Teams page.
export default class Index extends Page {
  static async load() {
    return {};
  }

  title() {
    return "Home";
  }

  onMount() {
    navigate("/web/teams", { replace: true });
  }

  render() {
    return <p>Welcome to soccer tracking!</p>;
  }
}
