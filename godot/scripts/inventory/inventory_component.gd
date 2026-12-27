class_name InventoryComponent
extends Node
## Data-driven, weight- and slot-constrained inventory management component.
## Supports stacking, splitting, swapping, durability wear, equipment, consumption,
## and full save/load dictionary serialization.

signal inventory_updated()
signal item_added(item_id: StringName, added_qty: int, leftover_qty: int)
signal item_removed(item_id: StringName, removed_qty: int)
signal item_used(item_id: StringName, message: String)
signal equipped_changed(slot_index: int, item_id: StringName)
signal item_broken(item_id: StringName, slot_index: int)
signal capacity_rejected(item_id: StringName, reason: String)

@export_range(4, 120, 1) var max_slots: int = 24
@export_range(5.0, 250.0, 1.0) var max_weight: float = 40.0
@export var load_default_database: bool = true

var database: ItemDatabase = ItemDatabase.new()
var slots: Array[InventorySlot] = []
var equipped_hotbar_index: int = 0
var equipped_armor_id: StringName = &""


func _ready() -> void:
	ensure_slot_capacity()
	if load_default_database and database.get_all_items().is_empty():
		database.load_from_directory()


func ensure_slot_capacity() -> void:
	while slots.size() < max_slots:
		slots.append(InventorySlot.new())
	if slots.size() > max_slots:
		slots.resize(max_slots)


func set_database(custom_db: ItemDatabase) -> void:
	database = custom_db


func get_total_weight() -> float:
	var total := 0.0
	for slot in slots:
		if slot.is_empty():
			continue
		var def := database.get_item(slot.item_id)
		if def != null:
			total += def.weight * slot.quantity
	return snappedf(total, 0.01)


func get_remaining_weight() -> float:
	return maxf(0.0, max_weight - get_total_weight())


func get_used_slot_count() -> int:
	var count := 0
	for slot in slots:
		if not slot.is_empty():
			count += 1
	return count


func count_item(item_id: StringName) -> int:
	var total := 0
	for slot in slots:
		if slot.item_id == item_id:
			total += slot.quantity
	return total


func has_item(item_id: StringName, quantity: int = 1) -> bool:
	return count_item(item_id) >= quantity


## Adds as many items as slot count and carry weight permit.
## Returns the leftover quantity that could not fit (0 means all added).
func add_item(item_id: StringName, quantity: int = 1, durability: int = -1) -> int:
	ensure_slot_capacity()
	var def := database.get_item(item_id)
	if def == null or quantity <= 0:
		return maxi(0, quantity)

	var weight_cap := quantity
	if def.weight > 0.0:
		var max_by_weight := int(floor(get_remaining_weight() / def.weight + 0.0001))
		weight_cap = mini(quantity, max_by_weight)

	if weight_cap <= 0:
		capacity_rejected.emit(item_id, "Carry weight limit reached.")
		return quantity

	var remaining := weight_cap

	# 1. Top up existing partial stacks first
	if def.is_stackable():
		for slot in slots:
			if slot.item_id == item_id and slot.quantity < def.max_stack:
				var room := def.max_stack - slot.quantity
				var take := mini(room, remaining)
				slot.quantity += take
				remaining -= take
				if remaining <= 0:
					break

	# 2. Fill empty slots with remaining units
	while remaining > 0:
		var empty_index := _find_first_empty_slot()
		if empty_index == -1:
			capacity_rejected.emit(item_id, "No empty inventory slots.")
			break
		var take := mini(def.max_stack, remaining)
		var init_dur := durability if durability >= 0 else (def.max_durability if def.has_durability() else -1)
		slots[empty_index] = InventorySlot.new(item_id, take, init_dur, def.mag_size)
		remaining -= take

	var added := weight_cap - remaining
	var leftover := quantity - added
	if added > 0:
		item_added.emit(item_id, added, leftover)
		_broadcast_change()
	return leftover


## Removes up to `quantity` of `item_id` across slots. Returns true if full amount was removed.
func remove_item(item_id: StringName, quantity: int = 1) -> bool:
	if quantity <= 0:
		return true
	if count_item(item_id) < quantity:
		return false

	var remaining := quantity
	for slot in slots:
		if slot.item_id != item_id or remaining <= 0:
			continue
		if slot.quantity > remaining:
			slot.quantity -= remaining
			remaining = 0
		else:
			remaining -= slot.quantity
			slot.clear()

	if equipped_armor_id == item_id and count_item(item_id) == 0:
		equipped_armor_id = &""

	item_removed.emit(item_id, quantity)
	_broadcast_change()
	return true


func remove_from_slot(slot_index: int, quantity: int = 1) -> bool:
	if not _is_valid_index(slot_index) or quantity <= 0:
		return false
	var slot := slots[slot_index]
	if slot.is_empty() or slot.quantity < quantity:
		return false
	var removed_id := slot.item_id
	slot.quantity -= quantity
	if slot.quantity <= 0:
		slot.clear()
	item_removed.emit(removed_id, quantity)
	_broadcast_change()
	return true


## Uses a consumable or equips an armor/weapon item in `slot_index`.
func use_slot(slot_index: int, survival_stats: SurvivalStats) -> Dictionary:
	if not _is_valid_index(slot_index):
		return {"ok": false, "message": "Invalid slot."}
	var slot := slots[slot_index]
	if slot.is_empty():
		return {"ok": false, "message": "Slot is empty."}
	var def := database.get_item(slot.item_id)
	if def == null:
		return {"ok": false, "message": "Unknown item."}

	if def.is_consumable():
		var msg := "Used %s." % def.display_name
		if survival_stats != null:
			var summary := survival_stats.apply_item_effects(def)
			msg = "%s: %s" % [def.display_name, summary]
		remove_from_slot(slot_index, 1)
		item_used.emit(def.id, msg)
		var bus := _get_event_bus()
		if bus != null:
			bus.item_used.emit(def.id, msg)
		return {"ok": true, "message": msg}

	if def.category == ItemData.Category.ARMOR:
		equipped_armor_id = def.id
		if survival_stats != null:
			survival_stats.armor_rating = def.armor_rating
			survival_stats.armor_insulation = def.insulation_warmth
		var msg := "Equipped %s (Armor +%d, Warmth +%.0f°C)." % [
			def.display_name,
			int(roundf(def.armor_rating)),
			def.insulation_warmth,
		]
		equipped_changed.emit(slot_index, def.id)
		_broadcast_change()
		return {"ok": true, "message": msg}

	if def.category in [ItemData.Category.WEAPON_MELEE, ItemData.Category.WEAPON_RANGED, ItemData.Category.TOOL]:
		equipped_hotbar_index = slot_index
		equipped_changed.emit(slot_index, def.id)
		var msg := "Equipped %s." % def.display_name
		return {"ok": true, "message": msg}

	return {"ok": false, "message": "%s cannot be used directly." % def.display_name}


func apply_durability_wear(slot_index: int, amount: int = 1) -> bool:
	if not _is_valid_index(slot_index) or amount <= 0:
		return false
	var slot := slots[slot_index]
	if slot.is_empty() or slot.durability < 0:
		return false
	slot.durability = maxi(0, slot.durability - amount)
	if slot.durability == 0:
		item_broken.emit(slot.item_id, slot_index)
		var bus := _get_event_bus()
		if bus != null:
			bus.item_broken.emit(slot.item_id)
	_broadcast_change()
	return true


func swap_slots(index_a: int, index_b: int) -> bool:
	if not _is_valid_index(index_a) or not _is_valid_index(index_b) or index_a == index_b:
		return false
	var temp := slots[index_a]
	slots[index_a] = slots[index_b]
	slots[index_b] = temp
	_broadcast_change()
	return true


func split_slot(from_index: int, split_amount: int) -> bool:
	if not _is_valid_index(from_index) or split_amount <= 0:
		return false
	var source := slots[from_index]
	if source.is_empty() or source.quantity <= split_amount:
		return false
	var def := database.get_item(source.item_id)
	if def == null or not def.is_stackable():
		return false
	var empty_index := _find_first_empty_slot()
	if empty_index == -1:
		return false
	source.quantity -= split_amount
	slots[empty_index] = InventorySlot.new(source.item_id, split_amount, -1, 0)
	_broadcast_change()
	return true


func get_slot_item_data(slot_index: int) -> ItemData:
	if not _is_valid_index(slot_index):
		return null
	var slot := slots[slot_index]
	if slot.is_empty():
		return null
	return database.get_item(slot.item_id)


func get_save_data() -> Dictionary:
	var serialized: Array[Dictionary] = []
	for slot in slots:
		serialized.append(slot.to_dict())
	return {
		"max_slots": max_slots,
		"max_weight": max_weight,
		"equipped_hotbar_index": equipped_hotbar_index,
		"equipped_armor_id": String(equipped_armor_id),
		"slots": serialized,
	}


func load_save_data(data: Dictionary) -> void:
	max_slots = int(data.get("max_slots", max_slots))
	max_weight = float(data.get("max_weight", max_weight))
	equipped_hotbar_index = int(data.get("equipped_hotbar_index", 0))
	equipped_armor_id = StringName(data.get("equipped_armor_id", ""))
	slots.clear()
	var raw_slots: Array = data.get("slots", [])
	for entry in raw_slots:
		if entry is Dictionary:
			slots.append(InventorySlot.from_dict(entry))
	ensure_slot_capacity()
	_broadcast_change()


func _find_first_empty_slot() -> int:
	for i in range(slots.size()):
		if slots[i].is_empty():
			return i
	return -1


func _is_valid_index(index: int) -> bool:
	return index >= 0 and index < slots.size()


func _broadcast_change() -> void:
	inventory_updated.emit()
	var bus := _get_event_bus()
	if bus != null:
		bus.inventory_changed.emit(slots, get_total_weight(), max_weight)


func _get_event_bus() -> Node:
	if not is_inside_tree():
		return null
	return get_node_or_null("/root/EventBus")
