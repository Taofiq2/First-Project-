class_name ItemDatabase
extends RefCounted
## Central registry for loading and querying ItemData resources.
## Scans res://resources/items/ automatically so adding a new .tres file expands the game.

const ITEMS_DIR := "res://resources/items/"

var _items: Dictionary = {}


func load_from_directory(dir_path: String = ITEMS_DIR) -> void:
	_items.clear()
	var dir := DirAccess.open(dir_path)
	if dir == null:
		push_warning("ItemDatabase: Unable to open directory: %s" % dir_path)
		return

	dir.list_dir_begin()
	var file_name := dir.get_next()
	while file_name != "":
		if not dir.current_is_dir() and file_name.ends_with(".tres"):
			var res := ResourceLoader.load(dir_path.path_join(file_name))
			if res is ItemData and res.id != &"":
				register_item(res)
		file_name = dir.get_next()
	dir.list_dir_end()


func register_item(item: ItemData) -> void:
	if item == null or item.id == &"":
		return
	_items[item.id] = item


func get_item(item_id: StringName) -> ItemData:
	return _items.get(item_id, null)


func has_item(item_id: StringName) -> bool:
	return _items.has(item_id)


func get_all_items() -> Array[ItemData]:
	var list: Array[ItemData] = []
	for item in _items.values():
		list.append(item)
	return list
