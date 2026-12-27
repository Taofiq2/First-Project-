class_name SurvivalStats
extends Node
## Modular player survival statistics component for Project Eclipse.
## Tracks Health, Stamina, Hunger, Thirst, Body Temperature, Bleeding, and Injury.
## Emits fine-grained signals and broadcasts through EventBus if present.

signal health_changed(current: float, maximum: float)
signal stamina_changed(current: float, maximum: float)
signal hunger_changed(current: float, maximum: float)
signal thirst_changed(current: float, maximum: float)
signal temperature_changed(current_celsius: float)
signal bleeding_changed(is_bleeding: bool)
signal injury_changed(is_injured: bool)
signal critical_state_changed(stat_name: StringName, is_critical: bool)
signal depleted(cause: StringName)

@export_group("Maximums")
@export var max_health: float = 100.0
@export var max_stamina: float = 100.0
@export var max_hunger: float = 100.0
@export var max_thirst: float = 100.0

@export_group("Starting Values")
@export var health: float = 100.0
@export var stamina: float = 100.0
@export var hunger: float = 92.0
@export var thirst: float = 90.0
@export var body_temperature: float = 37.0

@export_group("Decay & Recovery Rates (per second)")
@export var hunger_decay_rate: float = 0.14
@export var thirst_decay_rate: float = 0.21
@export var sprint_stamina_cost: float = 18.0
@export var swim_stamina_cost: float = 13.0
@export var jump_stamina_cost: float = 14.0
@export var stamina_regen_idle: float = 22.0
@export var stamina_regen_moving: float = 11.0
@export var stamina_regen_crouching: float = 18.0
@export var natural_regen_rate: float = 0.65
@export var bleed_damage_rate: float = 1.4
@export var starvation_damage_rate: float = 0.9
@export var dehydration_damage_rate: float = 1.25
@export var hypothermia_damage_rate: float = 1.1

@export_group("Thresholds")
@export var critical_fraction: float = 0.25
@export var injury_fraction: float = 0.35
@export var hypothermia_threshold: float = 34.0
@export var hyperthermia_threshold: float = 39.2
@export var recovery_need_threshold: float = 65.0

var is_bleeding: bool = false
var is_injured: bool = false
var is_dead: bool = false

# External context injected by movement / weather systems each tick
var is_moving: bool = false
var is_sprinting: bool = false
var is_crouching: bool = false
var is_swimming: bool = false
var in_shelter: bool = false
var near_heat_source: bool = false
var ambient_temperature: float = 18.0
var armor_insulation: float = 0.0
var armor_rating: float = 0.0

var _critical_flags: Dictionary = {
	&"health": false,
	&"stamina": false,
	&"hunger": false,
	&"thirst": false,
	&"temperature": false,
}


func _ready() -> void:
	emit_all_signals()


func _physics_process(delta: float) -> void:
	step(delta)


## Deterministic simulation step (also callable directly in headless unit tests).
func step(delta: float) -> void:
	if is_dead or delta <= 0.0:
		return

	var prev_health := health
	var prev_stamina := stamina
	var prev_hunger := hunger
	var prev_thirst := thirst
	var prev_temp := body_temperature
	var prev_injured := is_injured

	# 1. Stamina drain & regeneration
	if is_sprinting and is_moving and hunger > 8.0:
		stamina = maxf(0.0, stamina - sprint_stamina_cost * delta)
	elif is_swimming and is_moving:
		stamina = maxf(0.0, stamina - swim_stamina_cost * delta)
	else:
		var regen := stamina_regen_idle
		if is_crouching:
			regen = stamina_regen_crouching
		elif is_moving:
			regen = stamina_regen_moving
		stamina = minf(max_stamina, stamina + regen * delta)

	# 2. Hunger & thirst decay scaled by exertion
	var activity_mult := 0.72
	if is_swimming:
		activity_mult = 1.65
	elif is_sprinting and is_moving:
		activity_mult = 1.5
	elif is_moving:
		activity_mult = 1.15

	hunger = maxf(0.0, hunger - hunger_decay_rate * activity_mult * delta)
	thirst = maxf(0.0, thirst - thirst_decay_rate * activity_mult * delta)

	# 3. Body thermoregulation toward environmental equilibrium
	var effective_env := ambient_temperature + armor_insulation
	if in_shelter:
		effective_env += 6.0
	if near_heat_source:
		effective_env += 15.0
	if is_swimming:
		effective_env -= 10.0

	var target_temp := 37.0
	if effective_env < 10.0:
		target_temp = 37.0 - minf(6.5, (10.0 - effective_env) * 0.25)
	elif effective_env > 34.0:
		target_temp = 37.0 + minf(3.0, (effective_env - 34.0) * 0.16)

	body_temperature = lerpf(body_temperature, target_temp, clampf(delta * 0.045, 0.0, 1.0))

	# 4. Hazard damage accumulation
	var cause: StringName = &""
	if is_bleeding:
		health = maxf(0.0, health - bleed_damage_rate * delta)
		cause = &"bleeding"
	if hunger <= 0.05:
		health = maxf(0.0, health - starvation_damage_rate * delta)
		cause = &"starvation"
	if thirst <= 0.05:
		health = maxf(0.0, health - dehydration_damage_rate * delta)
		cause = &"dehydration"
	if body_temperature < hypothermia_threshold:
		health = maxf(0.0, health - hypothermia_damage_rate * delta)
		cause = &"hypothermia"

	# 5. Natural slow health recovery when well-fed, hydrated, warm, and stable
	var comfortable := (
		not is_bleeding
		and not is_injured
		and hunger >= recovery_need_threshold
		and thirst >= recovery_need_threshold
		and body_temperature >= 35.8
		and body_temperature <= 38.2
	)
	if comfortable and health < max_health:
		health = minf(max_health, health + natural_regen_rate * delta)

	# 6. Derived injury flag
	is_injured = health < (max_health * injury_fraction)

	# 7. Emit changed signals only when values shift meaningfully
	if not is_equal_approx(prev_health, health):
		health_changed.emit(health, max_health)
		_emit_bus_stat(&"health", health, max_health)
	if not is_equal_approx(prev_stamina, stamina):
		stamina_changed.emit(stamina, max_stamina)
		_emit_bus_stat(&"stamina", stamina, max_stamina)
	if not is_equal_approx(prev_hunger, hunger):
		hunger_changed.emit(hunger, max_hunger)
		_emit_bus_stat(&"hunger", hunger, max_hunger)
	if not is_equal_approx(prev_thirst, thirst):
		thirst_changed.emit(thirst, max_thirst)
		_emit_bus_stat(&"thirst", thirst, max_thirst)
	if absf(prev_temp - body_temperature) > 0.02:
		temperature_changed.emit(body_temperature)
	if prev_injured != is_injured:
		injury_changed.emit(is_injured)
		_emit_bus_effect(&"injured", is_injured)

	_evaluate_critical_states()

	if health <= 0.0:
		_trigger_death(cause if cause != &"" else &"trauma")


func apply_damage(raw_amount: float, cause: StringName = &"combat", inflicts_bleed: bool = false) -> float:
	if is_dead or raw_amount <= 0.0:
		return 0.0
	var mitigation := clampf(armor_rating / 100.0, 0.0, 0.68)
	var final_damage := maxf(1.0, raw_amount * (1.0 - mitigation))
	health = maxf(0.0, health - final_damage)
	is_injured = health < (max_health * injury_fraction)
	health_changed.emit(health, max_health)
	_emit_bus_stat(&"health", health, max_health)

	if inflicts_bleed and not is_bleeding:
		set_bleeding(true)

	_evaluate_critical_states()
	if health <= 0.0:
		_trigger_death(cause)
	return final_damage


func heal(amount: float) -> void:
	if is_dead or amount <= 0.0:
		return
	health = minf(max_health, health + amount)
	is_injured = health < (max_health * injury_fraction)
	health_changed.emit(health, max_health)
	_emit_bus_stat(&"health", health, max_health)
	_evaluate_critical_states()


func consume_stamina(amount: float) -> bool:
	if stamina < amount or is_dead:
		return false
	stamina = maxf(0.0, stamina - amount)
	stamina_changed.emit(stamina, max_stamina)
	_emit_bus_stat(&"stamina", stamina, max_stamina)
	_evaluate_critical_states()
	return true


func restore_stamina(amount: float) -> void:
	stamina = minf(max_stamina, stamina + maxf(0.0, amount))
	stamina_changed.emit(stamina, max_stamina)
	_emit_bus_stat(&"stamina", stamina, max_stamina)


func restore_hunger(amount: float) -> void:
	hunger = minf(max_hunger, hunger + maxf(0.0, amount))
	hunger_changed.emit(hunger, max_hunger)
	_emit_bus_stat(&"hunger", hunger, max_hunger)
	_evaluate_critical_states()


func restore_thirst(amount: float) -> void:
	thirst = minf(max_thirst, thirst + maxf(0.0, amount))
	thirst_changed.emit(thirst, max_thirst)
	_emit_bus_stat(&"thirst", thirst, max_thirst)
	_evaluate_critical_states()


func add_warmth(celsius: float) -> void:
	body_temperature = clampf(body_temperature + celsius, 30.0, 40.5)
	temperature_changed.emit(body_temperature)
	_evaluate_critical_states()


func set_bleeding(active: bool) -> void:
	if is_bleeding == active:
		return
	is_bleeding = active
	bleeding_changed.emit(is_bleeding)
	_emit_bus_effect(&"bleeding", is_bleeding)


func clear_injury() -> void:
	set_bleeding(false)
	if is_injured:
		is_injured = false
		injury_changed.emit(false)
		_emit_bus_effect(&"injured", false)


func apply_item_effects(item: ItemData) -> String:
	if item == null:
		return "Invalid item."
	var notes: PackedStringArray = []
	if item.health_restore > 0.0:
		heal(item.health_restore)
		notes.append("+%d HP" % int(roundf(item.health_restore)))
	if item.hunger_restore > 0.0:
		restore_hunger(item.hunger_restore)
		notes.append("+%d Hunger" % int(roundf(item.hunger_restore)))
	if item.thirst_restore > 0.0:
		restore_thirst(item.thirst_restore)
		notes.append("+%d Thirst" % int(roundf(item.thirst_restore)))
	if item.stamina_restore > 0.0:
		restore_stamina(item.stamina_restore)
		notes.append("+%d Stamina" % int(roundf(item.stamina_restore)))
	if item.warmth_bonus > 0.0:
		add_warmth(item.warmth_bonus)
		notes.append("+%.1f°C" % item.warmth_bonus)
	if item.cures_bleeding and is_bleeding:
		set_bleeding(false)
		notes.append("Bleeding stopped")
	if item.cures_injury and is_injured:
		clear_injury()
		notes.append("Injury stabilized")
	return ", ".join(notes) if notes.size() > 0 else "No effect"


func can_sprint() -> bool:
	return not is_dead and stamina > 4.0 and hunger > 8.0


func get_save_data() -> Dictionary:
	return {
		"health": health,
		"stamina": stamina,
		"hunger": hunger,
		"thirst": thirst,
		"body_temperature": body_temperature,
		"is_bleeding": is_bleeding,
		"is_injured": is_injured,
		"is_dead": is_dead,
	}


func load_save_data(data: Dictionary) -> void:
	health = clampf(float(data.get("health", max_health)), 0.0, max_health)
	stamina = clampf(float(data.get("stamina", max_stamina)), 0.0, max_stamina)
	hunger = clampf(float(data.get("hunger", max_hunger)), 0.0, max_hunger)
	thirst = clampf(float(data.get("thirst", max_thirst)), 0.0, max_thirst)
	body_temperature = float(data.get("body_temperature", 37.0))
	is_bleeding = bool(data.get("is_bleeding", false))
	is_injured = bool(data.get("is_injured", health < max_health * injury_fraction))
	is_dead = bool(data.get("is_dead", false))
	emit_all_signals()


func emit_all_signals() -> void:
	health_changed.emit(health, max_health)
	stamina_changed.emit(stamina, max_stamina)
	hunger_changed.emit(hunger, max_hunger)
	thirst_changed.emit(thirst, max_thirst)
	temperature_changed.emit(body_temperature)
	bleeding_changed.emit(is_bleeding)
	injury_changed.emit(is_injured)
	_evaluate_critical_states()


func _evaluate_critical_states() -> void:
	_check_flag(&"health", health <= max_health * critical_fraction)
	_check_flag(&"stamina", stamina <= max_stamina * 0.15)
	_check_flag(&"hunger", hunger <= max_hunger * critical_fraction)
	_check_flag(&"thirst", thirst <= max_thirst * critical_fraction)
	_check_flag(&"temperature", body_temperature < hypothermia_threshold or body_temperature > hyperthermia_threshold)


func _check_flag(stat_name: StringName, active: bool) -> void:
	if _critical_flags.get(stat_name, false) == active:
		return
	_critical_flags[stat_name] = active
	critical_state_changed.emit(stat_name, active)
	var bus := _get_event_bus()
	if bus != null:
		bus.vital_critical.emit(stat_name, active)


func _trigger_death(cause: StringName) -> void:
	is_dead = true
	depleted.emit(cause)
	var bus := _get_event_bus()
	if bus != null:
		bus.player_died.emit(cause)


func _emit_bus_stat(stat_name: StringName, current: float, maximum: float) -> void:
	var bus := _get_event_bus()
	if bus != null:
		bus.stat_changed.emit(stat_name, current, maximum)


func _emit_bus_effect(effect_name: StringName, active: bool) -> void:
	var bus := _get_event_bus()
	if bus != null:
		bus.status_effect_changed.emit(effect_name, active)


func _get_event_bus() -> Node:
	if not is_inside_tree():
		return null
	return get_node_or_null("/root/EventBus")
