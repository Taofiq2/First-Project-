class_name ItemData
extends Resource
## Data-driven item definition for Project Eclipse.
## Create new items in Godot Inspector as .tres resources without changing code.

enum Category {
	RESOURCE,
	CONSUMABLE,
	WEAPON_MELEE,
	WEAPON_RANGED,
	AMMO,
	ARMOR,
	TOOL,
	QUEST,
}

@export var id: StringName = &""
@export var display_name: String = ""
@export_multiline var description: String = ""
@export var category: Category = Category.RESOURCE
@export var icon: Texture2D

@export_group("Stacking & Economy")
@export_range(1, 999, 1) var max_stack: int = 20
@export_range(0.0, 100.0, 0.05) var weight: float = 0.5
@export_range(0, 10000, 1) var base_value: int = 5
@export_range(0.25, 3.0, 0.05) var scarcity_factor: float = 1.0

@export_group("Consumable Effects")
@export var health_restore: float = 0.0
@export var hunger_restore: float = 0.0
@export var thirst_restore: float = 0.0
@export var stamina_restore: float = 0.0
@export var warmth_bonus: float = 0.0
@export var cures_bleeding: bool = false
@export var cures_injury: bool = false

@export_group("Equipment & Combat")
@export_range(0, 500, 1) var max_durability: int = 0
@export var damage: float = 0.0
@export var armor_rating: float = 0.0
@export var insulation_warmth: float = 0.0
@export var attack_range: float = 2.5
@export var attack_cooldown: float = 0.6
@export var mag_size: int = 0
@export var ammo_item_id: StringName = &""


func is_stackable() -> bool:
	return max_stack > 1 and max_durability <= 0


func is_consumable() -> bool:
	return category == Category.CONSUMABLE


func is_equipment() -> bool:
	return category in [
		Category.WEAPON_MELEE,
		Category.WEAPON_RANGED,
		Category.ARMOR,
		Category.TOOL,
	]


func has_durability() -> bool:
	return max_durability > 0
