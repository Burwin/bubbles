import type { BubbleItem, BubbleSource, ChoreRepeat } from "@bubbles/core";

export interface HomeMaintenanceChore {
  id: string;
  title: string;
  repeat: ChoreRepeat;
  firstDueDate: string;
  // Fixed-time-of-year chores: the next due date now, and what marking done replaced (for Undo).
  scheduledDueDate?: string | null;
  dueBeforeDone?: { scheduledDueDate: string | null; repeat: ChoreRepeat } | null;
  lastDoneDate: string | null;
  importance?: number;
  notes: string;
}

// BUB-85, BUB-86, BUB-87: values the home maintenance forms and server save.
// The reusable core still accepts any importance.
export type ChoreImportance = 0.5 | 1 | 2;

export function isChoreImportance(value: unknown): value is ChoreImportance {
  return value === 0.5 || value === 1 || value === 2;
}

// BUB-30, BUB-84: show the nearest choice without changing the saved chore.
export function nearestChoreImportance(value: unknown): ChoreImportance {
  if (typeof value !== "number" || !Number.isFinite(value)) return 1;
  if (value < 0.75) return 0.5;
  if (value > 1.5) return 2;
  return 1;
}

export const homeMaintenanceAdapter: BubbleSource<HomeMaintenanceChore> = {
  id: "home-maintenance",
  name: "Home maintenance",
  toBubbleItems(records: HomeMaintenanceChore[]): BubbleItem[] {
    return records.map((chore) => {
      const item: BubbleItem = {
        id: chore.id,
        sourceId: "home-maintenance",
        title: chore.title,
        repeat: { ...chore.repeat },
        firstDueDate: chore.firstDueDate,
        lastDoneDate: chore.lastDoneDate,
        ...(chore.scheduledDueDate ? { scheduledDueDate: chore.scheduledDueDate } : {}),
        notes: chore.notes,
      };
      if (chore.importance !== undefined) {
        item.importance = chore.importance;
      }
      return item;
    });
  },
};

export const SEED_CHORES: HomeMaintenanceChore[] = [
  {
    id: "h-300",
    title: "Test smoke and CO detectors",
    repeat: { every: 1, unit: "months" },
    firstDueDate: "2027-01-01",
    lastDoneDate: null,
    notes:
      "Repeats: monthly (replace batteries yearly)\nHow to:\n1. Press and hold the test button on each smoke alarm and each CO alarm until it sounds.\n2. If one doesn't sound, replace its batteries and test again; replace the unit if it still fails.\n3. Once a year (e.g., when clocks change in the fall), replace the batteries in battery-powered units.\n4. Replace smoke alarms 10 years after their manufacture date and CO alarms per the maker's label (usually 5-7 years).",
  },
  {
    id: "h-301",
    title: "Test GFCI outlets",
    repeat: { every: 3, unit: "months" },
    firstDueDate: "2026-12-15",
    lastDoneDate: null,
    notes:
      "Repeats: every 3 months\nHow to:\n1. Find the GFCI outlets (kitchen, bathrooms, garage, exterior, crawlspace).\n2. Press TEST. The RESET button should pop out and power should cut (check with a lamp or phone charger).\n3. Press RESET to restore power.\n4. If TEST doesn't trip it, or RESET won't hold, the outlet needs replacing.",
  },
  {
    id: "h-302",
    title: "Check crawlspace for pests and moisture",
    repeat: { every: 3, unit: "months" },
    firstDueDate: "2026-12-15",
    lastDoneDate: null,
    notes:
      "Repeats: every 3 months\nHow to:\n1. Bring a flashlight and look for droppings, gnaw marks, nesting material, and new holes or gaps, especially around the open block cores from the addition cut and near the water heater.\n2. Check for standing water, damp soil, condensation on ducts/pipes, and musty smells.\n3. Check any traps and the one-way exclusion door on the exterior entry.\n4. If you find droppings, wet them with disinfectant before cleaning; don't sweep or vacuum them dry.\nOngoing rat problem: keep working the trap-then-seal plan.",
  },
  {
    id: "h-303",
    title: "Reopen outdoor hose bibs",
    repeat: { every: 12, unit: "months" },
    firstDueDate: "2027-04-01",
    lastDoneDate: null,
    notes:
      "Repeats: yearly (spring)\nHow to:\n1. Disconnect and drain any hoses left attached, and remove insulating covers.\n2. Slowly open the interior shutoff valve for each outdoor faucet (if it has one).\n3. Open each outdoor faucet and check for leaks at the faucet and inside where the pipe comes through the wall, which would mean a freeze crack.\n4. Close the faucets and reconnect hoses.",
  },
  {
    id: "h-304",
    title: "Water heater T&P valve test",
    repeat: { every: 12, unit: "months" },
    firstDueDate: "2027-01-15",
    lastDoneDate: null,
    notes:
      "Repeats: yearly\nHow to:\n1. Put a bucket under the T&P discharge pipe (the pipe running down the side of the tank from the valve near the top).\n2. Carefully lift the valve's lever briefly, then release it.\n3. Water should flow from the discharge pipe and stop completely when you let go.\n4. If no water comes out, or it keeps dripping afterward, replace the valve.\nCaution: the water is very hot.",
  },
  {
    id: "h-305",
    title: "Furnace tune-up",
    repeat: { every: 12, unit: "months" },
    firstDueDate: "2027-09-15",
    lastDoneDate: null,
    notes:
      "Repeats: yearly (fall)\nHow to:\n1. Schedule an HVAC tech for an annual inspection and cleaning before heating season, or inspect burners, flame sensor, condensate drain, and blower yourself.\n2. Test the thermostat in heat mode and confirm warm air reaches every room.",
  },
  {
    id: "h-306",
    title: "Water heater - drain/flush sediment",
    repeat: { every: 6, unit: "months" },
    firstDueDate: "2027-06-15",
    lastDoneDate: null,
    notes:
      "Repeats: every 6 months\nHow to:\n1. Turn off power (breaker) or set gas valve to Pilot/Off, and shut off the cold water supply valve.\n2. Attach a garden hose to the drain valve and run it to a floor drain or outside.\n3. Open a hot water faucet inside to let air in, then open the drain valve and flush until water runs clear.\n4. Close the drain valve, refill the tank with cold water until the indoor hot faucet runs steady, then restore power/gas.",
  },
  {
    id: "h-307",
    title: "Garage door - test auto-reverse and lubricate",
    repeat: { every: 6, unit: "months" },
    firstDueDate: "2026-12-15",
    lastDoneDate: null,
    notes:
      "Repeats: every 6 months\nHow to:\n1. Place a 2x4 flat on the floor under the door and close it; the door should reverse immediately on contact.\n2. Wave an object through the photo-eye beam while closing; the door should reverse.\n3. Spray garage door lubricant (silicone or lithium, not WD-40) on rollers, hinges, springs, and bearing plates.",
  },
  {
    id: "h-308",
    title: "Check exterior caulk and weatherstripping",
    repeat: { every: 12, unit: "months" },
    firstDueDate: "2027-05-01",
    lastDoneDate: null,
    notes:
      "Repeats: yearly (spring)\nHow to:\n1. Walk the exterior and inspect caulk around windows, doors, siding joints, and utility penetrations.\n2. Scrape out cracked or peeling caulk and reseal with exterior silicone or polyurethane caulk.\n3. Check door sweeps and weatherstripping for gaps or wear and replace if daylight shows through.",
  },
  {
    id: "h-309",
    title: "Winterize outdoor hose bibs",
    repeat: { every: 12, unit: "months" },
    firstDueDate: "2027-10-15",
    lastDoneDate: null,
    notes:
      "Repeats: yearly (fall, before the first hard freeze)\nHow to:\n1. Disconnect and drain all garden hoses and store them inside.\n2. Close the interior shutoff valve for each outdoor faucet (if present).\n3. Open each exterior faucet to drain remaining water, then install insulated faucet covers.",
  },
  {
    id: "h-310",
    title: "Clean gutters and downspouts",
    repeat: { every: 6, unit: "months" },
    firstDueDate: "2027-04-15",
    lastDoneDate: null,
    notes:
      "Repeats: every 6 months (spring and fall: April and November)\nHow to:\n1. Scoop leaves and debris out of all gutters.\n2. Flush gutters and downspouts with a garden hose to confirm water flows freely away from the foundation.\n3. Check hangers, seams, and splash blocks for leaks or sagging.",
  },
  {
    id: "h-311",
    title: "Clean range hood filter",
    repeat: { every: 3, unit: "months" },
    firstDueDate: "2026-12-15",
    lastDoneDate: null,
    notes:
      "Repeats: every 3 months\nHow to:\n1. Pop out the metal grease filter(s) from the range hood.\n2. Soak in hot water with dish soap and baking soda for 15-20 minutes, scrub gently, rinse, and dry completely before reinstalling.",
  },
  {
    id: "h-312",
    title: "Water heater - check anode rod",
    repeat: { every: 24, unit: "months" },
    firstDueDate: "2028-12-15",
    lastDoneDate: null,
    notes:
      "Repeats: every 2 years\nHow to:\n1. Shut off power/gas and cold water supply, and drain a few gallons to relieve pressure.\n2. Unscrew the anode rod hex head (usually 1-1/16 in. socket) from the top of the tank.\n3. Replace the rod if it is less than 1/2 in. thick, heavily coated in calcium, or exposes more than 6 in. of core wire.",
  },
  {
    id: "h-313",
    title: "Check/replace furnace filter",
    repeat: { every: 3, unit: "months" },
    firstDueDate: "2026-12-15",
    lastDoneDate: null,
    notes:
      "Repeats: every 3 months\nHow to:\n1. Turn off the HVAC system at the thermostat.\n2. Slide out the old filter, check the size and airflow arrow printed on the frame.\n3. Slide in a fresh filter with the arrow pointing toward the furnace/air handler, then restore the thermostat.",
  },
  {
    id: "h-314",
    title: "Clean dryer vent",
    repeat: { every: 12, unit: "months" },
    firstDueDate: "2027-03-15",
    lastDoneDate: null,
    notes:
      "Repeats: yearly\nHow to:\n1. Unplug the dryer (and shut off gas if gas-powered) and pull it out from the wall.\n2. Disconnect the vent duct and brush/vacuum lint from the dryer exhaust port, duct run, and exterior hood.\n3. Confirm the exterior flap opens freely when the dryer runs.",
  },
];
