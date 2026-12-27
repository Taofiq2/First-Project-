class_name EclipseEventBus
extends Node
## Decoupled global event bus for Project Eclipse systems.
## Avoids tight coupling between Player, Survival, Inventory, UI, and Audio nodes.

signal stat_changed(stat_name: StringName, current: float, maximum: float)
signal vital_critical(stat_name: StringName, is_critical: bool)
signal status_effect_changed(effect_name: StringName, active: bool)
signal player_died(cause: StringName)

signal inventory_changed(slots: Array, total_weight: float, max_weight: float)
signal item_added(item_id: StringName, quantity: int)
signal item_removed(item_id: StringName, quantity: int)
signal item_used(item_id: StringName, result_message: String)
signal item_equipped(slot_index: int, item_id: StringName)
signal item_broken(item_id: StringName)
signal notification_requested(message: String, severity: StringName)
