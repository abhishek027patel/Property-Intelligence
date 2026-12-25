"""Cost library rules (SSOT 14, 130.10): costItemProblems in packages/domain/src/cost-library.ts. The shared cases are in
packages/domain/test/vectors/costs.json. A library estimate is never a quote and never an actual cost."""
from .domain_data import COST_UNITS, DESIGN_PARTS

SYSTEMS = ("Structure", "Electrical", "Plumbing", "Interior", "Exterior", "Documents")
MAX_PER_UNIT = 1_00_00_000


def cost_item_problems(item: dict) -> list[str]:
    """Everything wrong with an item, in plain words."""
    low, high, unit = item["minPerUnit"], item["maxPerUnit"], item["unit"]
    problems = []
    if len(item["title"].strip()) < 3:
        problems.append("Give the work a name.")
    if unit not in COST_UNITS:
        problems.append("Choose a unit.")
    if low <= 0:
        problems.append("Rates must be positive amounts in rupees.")
    elif low > high:
        problems.append("The low rate is above the high rate.")
    elif high > MAX_PER_UNIT:
        problems.append("The high rate looks too large; check the unit.")
    elif low == high:
        problems.append("Give a range, not one figure: estimates are never precise (SSOT 14).")
    if len(item["assumptions"].strip()) < 10:
        problems.append("Say what the range assumes (scope, materials, access).")
    if len(item["exclusions"].strip()) < 5:
        problems.append("Say what the range excludes.")
    if len(item["source"].strip()) < 5:
        problems.append("Say where the range comes from.")
    if item.get("design"):
        label, units = DESIGN_PARTS[item["design"]]
        if unit not in units:
            problems.append(f"In the Design Studio, {label.lower()} is priced per {', '.join(units)}.")
    return problems
