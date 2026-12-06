import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "lib/payme.js" as Payme
import "lib/shared.js" as Shared

// Owns the PayMe connection; Panel.qml only mirrors the state injected below.
BarWidget {
  id: root
  moduleName: "com.paymepos.revenue"

  property var keyLookup: ["sh", "-c", "command -v secret-tool >/dev/null 2>&1 || exit 127; exec secret-tool lookup application payme-omarchy"]
  readonly property string instanceId: Date.now() + "-" + String(Math.random()).slice(2, 10)
  // curl's own --max-time ends requests first; this catches a curl that never started.
  readonly property int requestTimeoutMs: 15000
  readonly property int totalsRefreshMs: 300000
  readonly property int flashMs: 6000

  readonly property int pollSeconds: Payme.pollSeconds(root.setting("pollSeconds", 30))
  readonly property bool backgroundRefresh: root.setting("backgroundRefresh", true) !== false
  readonly property bool notify: root.setting("notify", false) === true
  readonly property bool hideAmounts: root.setting("hideAmounts", false) === true
  readonly property bool brandColors: root.setting("brandColors", true) !== false
  readonly property string storeUuid: Payme.cleanStoreUuid(root.setting("storeUuid", ""))

  property bool owner: false
  property string apiKey: ""
  property int sharedVersion: 0
  property bool pulledOnce: false

  property string keyState: "loading"
  property string errorKind: ""
  property int failures: 0
  property var totals: Payme.sumTotals([], new Date())
  property bool totalsLoaded: false
  property var payments: []
  property string lastUpdated: ""
  property bool testMode: false
  property string dashboard: ""
  property int flashId: 0
  property int flashCents: 0
  property string flashCurrency: "EUR"
  property bool flashing: false

  property var seen: []
  property bool seeded: false
  property bool paymentsBusy: false
  property bool totalsBusy: false
  property bool totalsRetry: false
  property var inflight: []
  property bool savingKey: false
  property string keyError: ""
  property string pendingKey: ""

  readonly property var sharedProperties: ["keyState", "errorKind", "failures", "totals", "totalsLoaded", "payments",
    "lastUpdated", "testMode", "dashboard", "flashId", "flashCents", "flashCurrency"]
  readonly property var mirroredProperties: ["bar", "settings", "keyState", "errorKind", "totals", "totalsLoaded",
    "payments", "lastUpdated", "testMode", "hideAmounts", "backgroundRefresh", "savingKey", "keyError", "brandColors"]

  readonly property bool opened: panelLoader.item ? panelLoader.item.opened === true : false
  readonly property bool popoutSwitchClosing: panelLoader.item ? panelLoader.item.popoutSwitchClosing === true : false
  readonly property bool blocked: root.errorKind === "auth" || root.errorKind === "forbidden"
  readonly property bool polling: root.owner && root.keyState === "ok" && !root.blocked && root.backgroundRefresh
  readonly property bool attention: root.blocked || root.keyState === "missing" || root.keyState === "keyring"

  readonly property string amountLabel: {
    if (root.vertical || root.keyState !== "ok" || root.blocked || !root.totalsLoaded || root.hideAmounts) {
      return ""
    }
    if (root.flashing) {
      return root.moneyText(root.flashCents, root.flashCurrency, 2, true)
    }
    return root.moneyText(root.totals.today, root.totals.currency, Payme.compactDecimals(root.totals.today), false)
  }

  readonly property string tooltip: {
    if (root.opened) {
      return ""
    }
    if (root.keyState === "loading") {
      return strings.t("status.loading")
    }
    if (root.keyState !== "ok") {
      return strings.t("status." + root.keyState + ".title")
    }
    if (root.blocked) {
      return strings.t("status." + root.errorKind + ".title")
    }
    if (root.errorKind !== "") {
      return strings.t("status." + root.errorKind)
    }
    if (root.hideAmounts || !root.totalsLoaded) {
      return strings.t("tooltip.hidden")
    }
    return strings.t("tooltip.today").arg(root.moneyText(root.totals.today, root.totals.currency, 2, false))
  }

  Commons.Translations {
    id: strings
    directory: Qt.resolvedUrl("i18n")
  }

  function moneyText(cents, currency, decimals, sign) {
    var locale = Qt.locale(Commons.I18n.formatLocale)
    return Payme.formatMoney(cents, currency, {
      decimals: decimals,
      decimalPoint: locale.decimalPoint,
      groupSeparator: locale.groupSeparator,
      sign: sign
    })
  }

  function injectPanel() {
    var target = panelLoader.item
    if (!target) {
      return
    }
    if ("anchorItem" in target) {
      target.anchorItem = button
    }
    if ("hostWidget" in target) {
      target.hostWidget = root
    }
    for (var i = 0; i < root.mirroredProperties.length; i++) {
      var name = root.mirroredProperties[i]
      if (name in target) {
        target[name] = root[name]
      }
    }
  }

  // ------------------------------------------------------------ ownership

  function tryClaim() {
    if (root.owner) {
      return
    }
    if (!Shared.claim(root.instanceId, root, Date.now())) {
      root.pullShared()
      return
    }
    root.owner = true
    root.loadKey()
  }

  function ownsConnection() {
    if (Shared.owner === root.instanceId) {
      return true
    }
    if (root.owner) {
      root.owner = false
      root.abortAll()
    }
    return false
  }

  function publish() {
    var snapshot = {}
    for (var i = 0; i < root.sharedProperties.length; i++) {
      snapshot[root.sharedProperties[i]] = root[root.sharedProperties[i]]
    }
    root.sharedVersion = Shared.publish(snapshot)
    Shared.heartbeat(root.instanceId, Date.now())
    root.injectPanel()
    root.broadcast("pullShared")
  }

  function pullShared() {
    if (root.owner || !Shared.snapshot || Shared.version === root.sharedVersion) {
      return
    }
    var previousFlash = root.flashId
    for (var i = 0; i < root.sharedProperties.length; i++) {
      var name = root.sharedProperties[i]
      root[name] = Shared.snapshot[name]
    }
    root.sharedVersion = Shared.version
    if (root.pulledOnce && root.flashId !== previousFlash) {
      root.startFlash()
    }
    root.pulledOnce = true
    root.injectPanel()
  }

  // ------------------------------------------------------------ key

  function loadKey() {
    if (!root.ownsConnection() || keyProc.running) {
      return
    }
    root.keyState = "loading"
    root.errorKind = ""
    root.publish()
    keyProc.command = root.keyLookup
    keyProc.running = true
  }

  function applyKey(code, key) {
    if (!root.ownsConnection()) {
      return
    }
    var changed = key !== root.apiKey
    root.apiKey = key
    root.errorKind = ""
    root.failures = 0
    if (changed) {
      root.seen = []
      root.seeded = false
      root.payments = []
      root.totalsLoaded = false
    }
    if (code === 127) {
      root.keyState = "keyring"
    } else {
      root.keyState = key === "" ? "missing" : "ok"
    }
    root.testMode = Payme.isTestKey(key)
    root.dashboard = Payme.dashboardUrl(key)
    root.publish()
    if (root.keyState === "ok") {
      root.pollPayments()
      root.refreshTotals()
    }
  }

  // ------------------------------------------------------------ requests

  function apiGet(path, done) {
    var proc = requestComponent.createObject(root, {
      command: Payme.curlArgs(root.apiKey, path),
      config: Payme.curlConfig(root.apiKey)
    })
    var entry = { proc: proc, done: done, started: Date.now(), finished: false }
    root.inflight = root.inflight.concat([entry])
    proc.completed.connect(function(code, output) {
      var result = Payme.curlResult(code, output)
      root.finishRequest(entry, result.status, result.text)
    })
    proc.running = true
  }

  function finishRequest(entry, status, text) {
    if (entry.finished) {
      return
    }
    entry.finished = true
    root.inflight = root.inflight.filter(function(item) { return item !== entry })
    root.stopRequest(entry)
    entry.done(status, text)
  }

  function stopRequest(entry) {
    entry.proc.running = false
    entry.proc.destroy()
  }

  function expireRequests() {
    var now = Date.now()
    var pending = root.inflight.slice()
    for (var i = 0; i < pending.length; i++) {
      if (now - pending[i].started > root.requestTimeoutMs) {
        root.finishRequest(pending[i], 0, "")
      }
    }
  }

  function abortAll() {
    var pending = root.inflight.slice()
    root.inflight = []
    for (var i = 0; i < pending.length; i++) {
      pending[i].finished = true
      root.stopRequest(pending[i])
    }
    root.paymentsBusy = false
    root.totalsBusy = false
  }

  function fail(status) {
    root.errorKind = status < 0 ? "error" : Payme.classifyStatus(status)
    root.failures += 1
    root.publish()
  }

  function recover() {
    root.errorKind = ""
    root.failures = 0
  }

  // ------------------------------------------------------------ polling

  function pollPayments() {
    if (!root.ownsConnection() || root.keyState !== "ok" || root.paymentsBusy) {
      return
    }
    root.paymentsBusy = true
    var store = root.storeUuid
    root.apiGet(Payme.paymentsPath(store), function(status, text) {
      root.paymentsBusy = false
      if (store !== root.storeUuid) {
        return
      }
      var rows = status === 200 ? Payme.parseRecords(text) : null
      if (rows === null) {
        root.fail(status === 200 ? -1 : status)
        return
      }
      var parsed = Payme.parsePayments(rows)
      var diff = Payme.diffPayments(root.seen, parsed, root.seeded)
      root.seen = diff.seen
      root.seeded = true
      root.payments = parsed
      root.lastUpdated = new Date().toISOString()
      root.recover()
      if (diff.fresh.length > 0) {
        root.announce(diff.fresh)
      }
      if (diff.fresh.length > 0 || root.totalsRetry) {
        root.refreshTotals()
      }
      root.publish()
    })
  }

  function refreshTotals() {
    if (!root.ownsConnection() || root.keyState !== "ok" || root.totalsBusy) {
      return
    }
    root.totalsBusy = true
    root.totalsRetry = false
    var now = new Date()
    var store = root.storeUuid
    var rows = []
    var failedStatus = 200
    var remaining = 2
    var collect = function(status, text) {
      var parsed = status === 200 ? Payme.parseRecords(text) : null
      if (parsed === null) {
        failedStatus = status === 200 ? -1 : status
      } else {
        rows = rows.concat(parsed)
      }
      remaining -= 1
      if (remaining > 0) {
        return
      }
      root.totalsBusy = false
      if (store !== root.storeUuid) {
        return
      }
      if (failedStatus !== 200) {
        root.totalsRetry = true
        root.fail(failedStatus)
        return
      }
      root.totals = Payme.sumTotals(rows, now)
      root.totalsLoaded = true
      root.publish()
    }
    root.apiGet(Payme.aggregatesPath("pending", now, store), collect)
    root.apiGet(Payme.aggregatesPath("closed", now, store), collect)
  }

  function refreshAll() {
    if (!root.owner) {
      if (Shared.leader && Shared.leader !== root) {
        try {
          Shared.leader.refreshAll()
        } catch (error) {
          Shared.release(Shared.owner)
        }
      }
      return
    }
    if (root.keyState !== "ok" || root.blocked) {
      root.loadKey()
      return
    }
    root.pollPayments()
    root.refreshTotals()
  }

  // ------------------------------------------------------------ new payments

  function startFlash() {
    root.flashing = true
    flashTimer.restart()
  }

  function announce(fresh) {
    var currency = fresh[0].currency
    root.flashCurrency = currency
    root.flashCents = Payme.freshSum(fresh, currency)
    root.flashId += 1
    root.startFlash()
    if (root.notify) {
      root.sendNotification(fresh)
    }
  }

  function sendNotification(fresh) {
    var first = fresh[0]
    var parts = []
    if (!root.hideAmounts) {
      parts.push(root.moneyText(Payme.freshSum(fresh, first.currency), first.currency, 2, false))
    }
    if (fresh.length === 1 && first.method !== "") {
      parts.push(first.method)
    }
    if (fresh.length === 1 && first.funding !== "") {
      parts.push(strings.t("funding." + first.funding))
    }
    var title = strings.tn("notify.title", fresh.length).arg(fresh.length)
    Quickshell.execDetached(["notify-send", "--app-name=PayMe", "--", title, parts.join(" · ")])
  }

  // ------------------------------------------------------------ actions

  function statusText() {
    if (root.keyState !== "ok" || root.errorKind !== "") {
      return root.keyState + (root.errorKind !== "" ? " " + root.errorKind : "")
    }
    var parts = ["ok", "payments " + root.payments.length, "updated " + root.lastUpdated]
    if (root.totalsLoaded && !root.hideAmounts) {
      parts.push("today " + root.moneyText(root.totals.today, root.totals.currency, 2, false))
      parts.push("7d " + root.moneyText(root.totals.week, root.totals.currency, 2, false))
      parts.push("30d " + root.moneyText(root.totals.month, root.totals.currency, 2, false))
    }
    return parts.join(" · ")
  }

  function openDashboard() {
    Quickshell.execDetached(["xdg-open", root.dashboard !== "" ? root.dashboard : Payme.dashboardUrl("")])
    root.close()
  }

  function saveKey(text) {
    var key = Payme.cleanKey(text)
    if (key === "") {
      root.keyError = "format"
      root.injectPanel()
      return false
    }
    if (storeProc.running) {
      return false
    }
    root.keyError = ""
    root.savingKey = true
    root.pendingKey = key
    root.injectPanel()
    storeProc.stdinEnabled = true
    storeProc.running = true
    return true
  }

  // ------------------------------------------------------------ lifecycle

  function open() {
    if (panelLoader.item) {
      panelLoader.item.open()
    }
  }

  function close() {
    if (panelLoader.item) {
      panelLoader.item.close()
    }
  }

  function toggle() {
    if (root.opened) {
      root.close()
    } else {
      root.open()
    }
  }

  function closeForPopoutSwitch() {
    if (panelLoader.item) {
      panelLoader.item.closeForPopoutSwitch()
    }
  }

  Component.onCompleted: root.tryClaim()
  Component.onDestruction: {
    if (!root.owner) {
      return
    }
    root.abortAll()
    Shared.release(root.instanceId)
  }
  onBarChanged: root.injectPanel()
  onSettingsChanged: root.injectPanel()
  onOpenedChanged: {
    if (root.opened) {
      root.refreshAll()
    }
  }
  onStoreUuidChanged: {
    if (!root.owner) {
      return
    }
    root.abortAll()
    root.seen = []
    root.seeded = false
    root.payments = []
    root.totalsLoaded = false
    root.publish()
    root.refreshAll()
  }

  Timer {
    interval: (root.errorKind === "" ? root.pollSeconds : Payme.backoffSeconds(root.failures, root.pollSeconds)) * 1000
    repeat: true
    running: root.polling
    onTriggered: root.pollPayments()
  }

  Timer {
    interval: root.totalsRefreshMs
    repeat: true
    running: root.polling
    onTriggered: root.refreshTotals()
  }

  Timer {
    interval: 20000
    repeat: true
    running: root.owner
    onTriggered: {
      if (root.ownsConnection()) {
        Shared.heartbeat(root.instanceId, Date.now())
      }
    }
  }

  Timer {
    interval: 2000
    repeat: true
    running: !root.owner
    onTriggered: root.tryClaim()
  }

  Timer {
    interval: 1000
    repeat: true
    running: root.inflight.length > 0
    onTriggered: root.expireRequests()
  }

  Timer {
    id: flashTimer
    interval: root.flashMs
    onTriggered: root.flashing = false
  }

  Process {
    id: keyProc
    property string outText: ""
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: keyProc.outText = text
    }
    onExited: function(code) {
      var key = code === 0 ? Payme.cleanKey(keyProc.outText) : ""
      keyProc.outText = ""
      root.applyKey(code, key)
    }
  }

  Component {
    id: requestComponent

    Process {
      id: request
      property string config: ""
      property string output: ""
      property int exitCode: -1
      property bool exited: false
      property bool streamDone: false
      signal completed(int code, string body)

      function settle() {
        if (request.exited && request.streamDone) {
          request.completed(request.exitCode, request.output)
        }
      }

      stdinEnabled: true
      stdout: StdioCollector {
        waitForEnd: true
        onStreamFinished: {
          request.output = text
          request.streamDone = true
          request.settle()
        }
      }
      onStarted: {
        request.write(request.config)
        request.config = ""
        request.stdinEnabled = false
      }
      onExited: function(code) {
        request.exitCode = code
        request.exited = true
        request.settle()
      }
    }
  }

  IpcHandler {
    target: "com.paymepos.revenue"

    function status(): string { return root.statusText() }
    function refresh(): void { root.refreshAll() }
    function open(): void { root.open() }
    function close(): void { root.close() }
    function toggle(): void { root.toggle() }
  }

  Process {
    id: storeProc
    command: ["secret-tool", "store", "--label=PayMe API key", "application", "payme-omarchy"]
    onStarted: {
      storeProc.write(root.pendingKey)
      root.pendingKey = ""
      storeProc.stdinEnabled = false
    }
    onExited: function(code) {
      root.pendingKey = ""
      root.savingKey = false
      root.keyError = code === 0 ? "" : "store"
      root.injectPanel()
      if (code === 0) {
        root.refreshAll()
      }
    }
  }

  Loader {
    id: panelLoader
    active: true
    source: Qt.resolvedUrl("Panel.qml")
    visible: false
    onLoaded: {
      root.injectPanel()
      Qt.callLater(root.injectPanel)
    }
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  TextMetrics {
    id: amountMetrics
    font.family: button.fontFamily
    font.pixelSize: button.fontSize
    text: root.amountLabel
  }

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    labelText: root.amountLabel
    slotSize: root.amountLabel === "" ? Style.bar.iconSlot : Math.ceil(Style.bar.iconSlot + amountMetrics.advanceWidth + Style.space(4))
    iconComponent: Component {
      PayMeMark {
        brand: root.brandColors && !root.attention
        color: button.active && button.useActiveColor ? button.activeColor : button.foreground
      }
    }
    active: root.flashing || root.attention
    activeColor: root.flashing ? Commons.Color.accent : (root.bar ? root.bar.urgent : Commons.Color.urgent)
    dimmed: root.keyState === "loading" || (root.errorKind !== "" && !root.blocked)
    tooltipText: root.tooltip
    onPressed: function(mouseButton) {
      if (mouseButton === Qt.LeftButton) {
        root.toggle()
        return
      }
      root.refreshAll()
    }
  }
}
