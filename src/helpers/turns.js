import { TURNS_PER_PHASE } from "../settings.js";
export { TURNS_PER_PHASE };


// The phase the game is in after `turns` clicks on "Next": 0 until the
// first phase is over, then 1, 2... - how many phases have ended.
export const phaseOfTurn = (turns) => Math.floor(turns / TURNS_PER_PHASE);
