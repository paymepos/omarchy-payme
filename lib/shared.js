.pragma library

// One copy per shell: every monitor's bar loads the widget, only the owner talks to PayMe.

var STALE_MS = 90000
var owner = ""
var leader = null
var beat = 0
var snapshot = null
var version = 0

/**
 * Take ownership when nobody holds it or the owner stopped beating.
 * @param {string} id instance id
 * @param {Object} item the widget that wants to own the PayMe connection
 * @param {number} now epoch milliseconds
 * @returns {boolean} true when this instance owns it
 */
function claim(id, item, now) {
  if (owner === "" || now - beat > STALE_MS) {
    owner = id
    leader = item
    beat = now
  }
  return owner === id
}

/**
 * @param {string} id instance id
 * @param {number} now epoch milliseconds
 */
function heartbeat(id, now) {
  if (owner === id) {
    beat = now
  }
}

/**
 * @param {string} id instance id giving up ownership
 */
function release(id) {
  if (owner !== id) {
    return
  }
  owner = ""
  leader = null
}

/**
 * @param {Object} state widget state every instance mirrors
 * @returns {number} the new version
 */
function publish(state) {
  snapshot = state
  version += 1
  return version
}
