class_name SurvivalPlayerController
extends Node
## Example integration wiring SurvivalStats and InventoryComponent together
## with Player movement states, environment exposure, and input bindings.

@onready var stats: SurvivalStats = $SurvivalStats
@onready var inventory: InventoryComponent = $InventoryComponent


func _ready() -> void:
	stats.depleted.connect(_on_player_depleted)
	inventory.capacity_rejected.connect(_on_capacity_rejected)
	inventory.add_item(&"wood", 4)
	inventory.add_item(&"water_flask", 2)
	inventory.add_item(&"bandage", 2)
	inventory.add_item(&"pipe_wrench", 1)
	inventory.add_item(&"layered_coat", 1)


func update_movement_context(moving: bool, sprinting: bool, crouching: bool, swimming: bool) -> void:
	stats.is_moving = moving
	stats.is_sprinting = sprinting and stats.can_sprint()
	stats.is_crouching = crouching
	stats.is_swimming = swimming


func update_environment_context(ambient_temp_c: float, in_shelter: bool, near_fire: bool) -> void:
	stats.ambient_temperature = ambient_temp_c
	stats.in_shelter = in_shelter
	stats.near_heat_source = near_fire


func try_jump() -> bool:
	return stats.consume_stamina(stats.jump_stamina_cost)


func use_hotbar_slot(slot_index: int) -> Dictionary:
	return inventory.use_slot(slot_index, stats)


func save_state() -> Dictionary:
	return {
		"stats": stats.get_save_data(),
		"inventory": inventory.get_save_data(),
	}


func load_state(data: Dictionary) -> void:
	if data.has("stats"):
		stats.load_save_data(data["stats"])
	if data.has("inventory"):
		inventory.load_save_data(data["inventory"])


func _on_player_depleted(cause: StringName) -> void:
	print("Player collapsed due to: ", cause)


func _on_capacity_rejected(item_id: StringName, reason: String) -> void:
	print("Cannot pick up %s: %s" % [item_id, reason])
