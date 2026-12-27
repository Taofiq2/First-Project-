extends SceneTree
## Headless automated test runner for Project Eclipse GDScript core systems.
## Run with: godot --headless --script res://tests/test_survival_inventory.gd

var _passed := 0
var _failed := 0


func _init() -> void:
	print("=== Project Eclipse: Core Survival & Inventory Tests ===")
	_test_survival_decay_and_recovery()
	_test_damage_armor_and_bleeding()
	_test_inventory_stacking_weight_and_use()
	_test_inventory_split_swap_and_durability()
	_test_serialization_round_trip()
	print("Results: %d passed, %d failed" % [_passed, _failed])
	quit(1 if _failed > 0 else 0)


func _assert(condition: bool, label: String) -> void:
	if condition:
		_passed += 1
		print("  [PASS] ", label)
	else:
		_failed += 1
		printerr("  [FAIL] ", label)


func _make_test_db() -> ItemDatabase:
	var db := ItemDatabase.new()
	var wood := ItemData.new()
	wood.id = &"wood"
	wood.display_name = "Pine Timber"
	wood.category = ItemData.Category.RESOURCE
	wood.max_stack = 5
	wood.weight = 1.0

	var bandage := ItemData.new()
	bandage.id = &"bandage"
	bandage.display_name = "Field Bandage"
	bandage.category = ItemData.Category.CONSUMABLE
	bandage.max_stack = 10
	bandage.weight = 0.2
	bandage.health_restore = 35.0
	bandage.cures_bleeding = true

	var wrench := ItemData.new()
	wrench.id = &"pipe_wrench"
	wrench.display_name = "Pipe Wrench"
	wrench.category = ItemData.Category.WEAPON_MELEE
	wrench.max_stack = 1
	wrench.weight = 2.0
	wrench.max_durability = 3

	var coat := ItemData.new()
	coat.id = &"layered_coat"
	coat.display_name = "Layered Coat"
	coat.category = ItemData.Category.ARMOR
	coat.max_stack = 1
	coat.weight = 2.0
	coat.max_durability = 100
	coat.armor_rating = 20.0
	coat.insulation_warmth = 6.0

	db.register_item(wood)
	db.register_item(bandage)
	db.register_item(wrench)
	db.register_item(coat)
	return db


func _test_survival_decay_and_recovery() -> void:
	var stats := SurvivalStats.new()
	stats.is_moving = true
	stats.is_sprinting = true
	var start_stamina := stats.stamina
	var start_hunger := stats.hunger
	var start_thirst := stats.thirst

	stats.step(2.0)
	_assert(stats.stamina < start_stamina, "Sprinting drains stamina")
	_assert(stats.hunger < start_hunger, "Activity drains hunger")
	_assert(stats.thirst < start_thirst, "Activity drains thirst")

	stats.is_sprinting = false
	stats.is_moving = false
	var stamina_after_sprint := stats.stamina
	stats.step(2.0)
	_assert(stats.stamina > stamina_after_sprint, "Idle regenerates stamina")
	stats.free()


func _test_damage_armor_and_bleeding() -> void:
	var stats := SurvivalStats.new()
	stats.armor_rating = 25.0
	var dealt := stats.apply_damage(40.0, &"raider", true)
	_assert(is_equal_approx(dealt, 30.0), "Armor mitigates incoming damage accurately")
	_assert(stats.is_bleeding, "Bleed flag activates when damage inflicts bleed")
	var hp_before_bleed := stats.health
	stats.step(3.0)
	_assert(stats.health < hp_before_bleed, "Active bleeding drains health over time")
	stats.free()


func _test_inventory_stacking_weight_and_use() -> void:
	var stats := SurvivalStats.new()
	stats.health = 50.0
	stats.set_bleeding(true)

	var inv := InventoryComponent.new()
	inv.load_default_database = false
	inv.max_slots = 4
	inv.max_weight = 10.0
	inv.set_database(_make_test_db())
	inv.ensure_slot_capacity()

	var leftover := inv.add_item(&"wood", 8)
	_assert(leftover == 0, "Wood stacks across two slots when exceeding max_stack=5")
	_assert(inv.get_used_slot_count() == 2, "Wood occupies exactly 2 slots")
	var rejected := inv.add_item(&"wood", 5)
	_assert(rejected == 3, "Carry weight cap rejects overflow items cleanly")

	inv.add_item(&"bandage", 2)
	var use_res := inv.use_slot(2, stats)
	_assert(bool(use_res.get("ok", false)), "Using bandage succeeds")
	_assert(is_equal_approx(stats.health, 85.0), "Bandage restores expected health")
	_assert(not stats.is_bleeding, "Bandage stops active bleeding")
	_assert(inv.count_item(&"bandage") == 1, "Bandage decrements stack quantity")
	inv.free()
	stats.free()


func _test_inventory_split_swap_and_durability() -> void:
	var inv := InventoryComponent.new()
	inv.load_default_database = false
	inv.max_slots = 4
	inv.max_weight = 20.0
	inv.set_database(_make_test_db())
	inv.ensure_slot_capacity()

	inv.add_item(&"wood", 5)
	_assert(inv.split_slot(0, 2), "Split stack creates second stack slot")
	_assert(inv.slots[0].quantity == 3 and inv.slots[1].quantity == 2, "Split quantities balance accurately")
	_assert(inv.swap_slots(0, 1), "Swap exchanges two slots")
	_assert(inv.slots[0].quantity == 2 and inv.slots[1].quantity == 3, "Swapped slots preserve quantities")

	inv.add_item(&"pipe_wrench", 1)
	var broken := false
	inv.item_broken.connect(func(_id: StringName, _idx: int) -> void: broken = true)
	inv.apply_durability_wear(2, 3)
	_assert(broken and inv.slots[2].durability == 0, "Durability wear emits item_broken at zero")
	inv.free()


func _test_serialization_round_trip() -> void:
	var inv := InventoryComponent.new()
	inv.load_default_database = false
	inv.max_slots = 6
	inv.max_weight = 30.0
	inv.set_database(_make_test_db())
	inv.ensure_slot_capacity()
	inv.add_item(&"wood", 4)
	inv.add_item(&"layered_coat", 1)
	var saved := inv.get_save_data()

	var restored := InventoryComponent.new()
	restored.load_default_database = false
	restored.set_database(_make_test_db())
	restored.load_save_data(saved)
	_assert(restored.count_item(&"wood") == 4, "Restored inventory keeps exact wood count")
	_assert(restored.count_item(&"layered_coat") == 1, "Restored inventory keeps armor item")
	inv.free()
	restored.free()
