// The Getting started guide, on a team's pages until its first game is
// started, and each page's "How this page works".
import type { Team } from "../data/db.js";
import { settings } from "../data/global-model.js";
import { positionGetAll } from "../data/repo-player-game.js";
import { gameStatesGet } from "../data/repo-team.js";
import { todayDateString } from "../data/utils.js";
import { Component } from "../app/runtime.js";
import {
  nextSetupStep,
  setupSteps,
  type SetupProgress,
  type SetupStep,
  type SetupStepId,
} from "./setup-guide-logic.js";

// The Getting started guide shows unless the coach turned it off in
// Settings. The ? for a page's help is always there.
export async function showHelp(): Promise<boolean> {
  return !(await settings()).hideHelp;
}

export async function setupProgress(team: Team): Promise<SetupProgress> {
  let [{ positions }, states] = await Promise.all([
    positionGetAll(team.id),
    gameStatesGet(team.id, team.games),
  ]);
  let started = states.find((x) => x.status);
  let today = todayDateString();
  let soonest =
    [...team.games].sort((a, b) => a.date.localeCompare(b.date)).find((x) => x.date >= today) ??
    team.games[0];
  return {
    teamId: team.id,
    players: team.players.filter((x) => x.active).length,
    positions: positions.flat().length,
    games: team.games.length,
    gameId: started?.gameId ?? soonest?.id,
    started: !!started,
  };
}

// The team's next setup step, for its card on the Teams page.
export async function nextSetupStepFor(team: Team): Promise<SetupStep | undefined> {
  if (!(await showHelp())) return;
  return nextSetupStep(setupSteps(await setupProgress(team)));
}

export interface Guide {
  steps: SetupStep[];
  next: SetupStep;
}

// The guide's steps, or null once they're done (or the guide is off).
export async function setupGuide(team: Team): Promise<Guide | null> {
  let steps = setupSteps(await setupProgress(team));
  let next = nextSetupStep(steps);
  if (!next || !(await showHelp())) return null;
  return { steps, next };
}

interface Props {
  // The step this page is for.
  page: SetupStepId;
  guide: Guide | null;
  // Hands the page this guide, to refresh as the steps are done.
  bind?: (guide: SetupGuide) => void;
}

// Getting started: the steps from a new team to its first match. #setupGuide
// is always there, empty once they're done.
export class SetupGuide extends Component<Props> {
  guide = this.props.guide;

  onMount() {
    this.props.bind?.(this);
  }

  async refresh(team: Team) {
    this.guide = await setupGuide(team);
    this.update();
  }

  number() {
    return this.guide ? this.guide.steps.indexOf(this.guide.next) + 1 : 0;
  }

  render() {
    return (
      <section
        id="setupGuide"
        class={this.guide ? "setup-guide" : null}
        aria-labelledby={this.guide ? "setupGuideTitle" : null}
      >
        {this.guide && (
          <h3 id="setupGuideTitle">
            Getting started{" "}
            <small>
              Step {this.number()} of {this.guide.steps.length}
            </small>
          </h3>
        )}
        {this.guide && (
          <ol>
            {this.guide.steps.map((step, i) => (
              <li
                key={step.id}
                class={step.done ? "is-done" : step.id === this.guide?.next.id ? "is-next" : null}
                aria-current={!step.done && step.id === this.guide?.next.id ? "step" : null}
              >
                <span class="step-mark" aria-hidden="true">
                  {step.done ? "✓" : i + 1}
                </span>
                <span>
                  {step.id === this.props.page ? (
                    <strong>{step.title}</strong>
                  ) : (
                    <a href={step.url} target="_self">
                      {step.title}
                    </a>
                  )}
                  {step.done && <span class="visually-hidden"> (done)</span>}
                  {!step.done && step.id === this.guide?.next.id && (
                    <span class="step-todo">{step.todo}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    );
  }
}

// A page's "How this page works": a popover, opened by the ? in the header
// (app/layout.tsx), or after End on the match screen. app.css hides the
// header's ? on pages without one. Tapping outside it or Close shuts it.
export class Help extends Component<{ title?: string; children?: JSX.Children }> {
  render() {
    return (
      <div id="pageHelp" class="help-popover" popover="" aria-labelledby="pageHelpTitle">
        <div class="help-popover-head">
          <h2 id="pageHelpTitle">{this.props.title ?? "How this page works"}</h2>
          <button
            type="button"
            class="condense-padding"
            popovertarget="pageHelp"
            popovertargetaction="hide"
          >
            Close
          </button>
        </div>
        <div class="help-body">{this.props.children}</div>
      </div>
    );
  }
}
