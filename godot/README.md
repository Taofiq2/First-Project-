# Project Eclipse — Godot 4.x Core Survival & Inventory

This directory contains the modular GDScript implementation of Project Eclipse's core survival and data-driven inventory systems, targeting Godot 4.3+ (Android & Windows).

## Structure

- `project.godot` — Engine config with `EventBus` autoload and mobile-friendly renderer settings.
- `scripts/core/event_bus.gd` — Global signal hub decoupling gameplay systems from UI/audio.
- `scripts/survival/survival_stats.gd` — Health, stamina, hunger, thirst, body temperature, bleeding, injury, natural recovery, critical thresholds, and save serialization.
- `scripts/inventory/item_data.gd` — Data-driven `Resource` definition for consumables, weapons, armor, ammo, tools, and resources.
- `scripts/inventory/inventory_slot.gd` — Runtime slot state with stack count, durability, and magazine ammo.
- `scripts/inventory/item_database.gd` — Directory loader scanning `res://resources/items/*.tres`.
- `scripts/inventory/inventory_component.gd` — Weight- and slot-constrained inventory with stacking, splitting, swapping, durability wear, equipment, consumption, and save/load support.
- `scripts/player/survival_player_controller.gd` — Example integration controller connecting movement/environment context to stats and inventory.
- `resources/items/*.tres` — Ready-to-use data-driven item definitions (`wood`, `scrap`, `water_flask`, `camp_stew`, `bandage`, `pipe_wrench`, `layered_coat`).
- `scenes/survival_demo.tscn` — Starter scene hooking the controller, stats, and inventory nodes together.
- `tests/test_survival_inventory.gd` — Headless automated test suite.

## Running Headless Tests

```bash
godot --headless --path godot --script res://tests/test_survival_inventory.gd
```

## Opening in Godot

1. Open Godot 4.3+ and import `godot/project.godot`.
2. Add new items by creating a new `ItemData` resource inside `res://resources/items/`.
3. Connect UI bars and inventory grids to `EventBus.stat_changed` and `EventBus.inventory_changed`.
