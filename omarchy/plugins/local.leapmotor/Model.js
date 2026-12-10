.pragma library

// Pure helpers for the Leapmotor panel: state formatting, command result
// reading, and the timed-climate record. Kept free of QML so the same shapes
// can be exercised from a plain script.

// ---------------------------------------------------------------- state

function stateSummary(state) {
  if (!state || state.ok !== true) return "No data"
  var parts = []
  parts.push(String(state.lock_text || "?"))
  if (state.plug_text && state.plug_text !== "unplugged") parts.push(state.plug_text)
  if (state.climate_text && state.climate_text !== "off") parts.push(state.climate_text)
  return parts.join(" · ")
}

function socText(state) {
  if (!state || state.soc === undefined || state.soc === null) return "--"
  return String(Math.round(Number(state.soc))) + "%"
}

function rangeText(state) {
  if (!state || state.range_km === undefined || state.range_km === null) return "--"
  return String(Math.round(Number(state.range_km))) + " km"
}

function ageText(state) {
  if (!state || state.age_s === undefined || state.age_s === null || state.age_s < 0) return "no clock"
  var s = Number(state.age_s)
  if (s < 60) return s + "s ago"
  if (s < 3600) return Math.floor(s / 60) + "m ago"
  return Math.floor(s / 3600) + "h ago"
}

function lockText(state) {
  if (!state || state.locked === null || state.locked === undefined) return "?"
  return state.locked ? "locked" : "UNLOCKED"
}

function plugText(state) {
  if (!state) return ""
  if (state.charging) return "charging"
  var p = String(state.plug || "")
  return p === "unplugged" ? "" : p
}

function climateText(state) {
  if (!state || !state.climate_on) return "off"
  if (state.climate_cooling) return "cooling"
  return "on"
}

// ---------------------------------------------------------------- commands

// A command response is the JSON Mate returns from /api/command/<name>.
// Returns a short line for the panel; ok=false carries the reason.
function commandResultText(raw) {
  var data = parseJson(raw)
  if (!data) return "No answer"
  if (data.ok === true) {
    if (data.status === "accepted_unconfirmed") return "Sent · unconfirmed"
    if (data.status === "pending") return "Sent · still running"
    return "Sent"
  }
  if (data.cooldown === true) return "Not sent — retry in " + String(data.retry_in || "?") + "s"
  if (data.unsupported === true) return "Not supported on this car"
  if (data.blocked === true) return "Refused while driving"
  return String(data.error || "Failed").substring(0, 60)
}

// ---------------------------------------------------------------- timed

function parseJson(raw) {
  try {
    var parsed = JSON.parse(String(raw === undefined || raw === null ? "" : raw).trim() || "null")
    return parsed && typeof parsed === "object" ? parsed : null
  } catch (e) {
    return null
  }
}

// "HH:MM" for the next occurrence of `hhmm` — today when still ahead, else
// tomorrow. Display only; the CLI computes the real delta when scheduling.
function nextOccurrenceText(hhmm, now) {
  var m = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(String(hhmm || ""))
  if (!m) return ""
  var target = new Date(now || Date.now())
  target.setHours(parseInt(m[1], 10), parseInt(m[2], 10), 0, 0)
  var day = "today"
  if (target.getTime() <= Date.now()) {
    target.setDate(target.getDate() + 1)
    day = "tomorrow"
  }
  return day + " at " + hhmm
}

function validTime(hhmm) {
  return /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(String(hhmm || ""))
}

// Fifteen-minute stops across the day for the dropdown.
function timeOptions() {
  var out = []
  for (var h = 0; h < 24; h++) {
    for (var q = 0; q < 4; q++) {
      var mm = q * 15
      out.push(("0" + h).slice(-2) + ":" + ("0" + mm).slice(-2))
    }
  }
  return out
}
