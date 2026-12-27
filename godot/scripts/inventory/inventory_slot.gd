class_name InventorySlot
extends Resource
## Runtime container representing a single slot inside an InventoryComponent.

@export var item_id: StringName = &""
@export var quantity: int = 0
@export var durability: int = -1
@export var ammo_in_mag: int = 0


func _init(
	p_item_id: StringName = &"",
	p_quantity: int = 0,
	p_durability: int = -1,
	p_ammo_in_mag: int = 0
) -> void:
	item_id = p_item_id
	quantity = p_quantity
	durability = p_durability
	ammo_in_mag = p_ammo_in_mag


func is_empty() -> bool:
	return item_id == &"" or quantity <= 0


func clear() -> void:
	item_id = &""
	quantity = 0
	durability = -1
	ammo_in_mag = 0


func to_dict() -> Dictionary:
	return {
		"item_id": String(item_id),
		"quantity": quantity,
		"durability": durability,
		"ammo_in_mag": ammo_in_mag,
	}


static func from_dict(data: Dictionary) -> InventorySlot:
	return InventorySlot.new(
		StringName(data.get("item_id", "")),
		int(data.get("quantity", 0)),
		int(data.get("durability", -1)),
		int(data.get("ammo_in_mag", 0))
	)
