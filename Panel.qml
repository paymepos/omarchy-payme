import QtQuick
import QtQuick.Controls
import Quickshell
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "lib/payme.js" as Payme

// Passive view: BarWidget.qml owns every PayMe request and injects the state below.
Panel {
  id: root
  moduleName: "com.paymepos.revenue"

  property var anchorItem: null
  property var hostWidget: null
  readonly property var barIdentity: hostWidget || root

  property string keyState: "loading"
  property string errorKind: ""
  property var totals: ({ currency: "EUR", today: 0, week: 0, month: 0, count: 0, otherCurrencies: 0 })
  property bool totalsLoaded: false
  property var payments: []
  property string lastUpdated: ""
  property bool testMode: false
  property bool hideAmounts: false
  property bool savingKey: false
  property string keyError: ""
  property bool brandColors: true
  property bool backgroundRefresh: true

  readonly property color foreground: bar ? bar.foreground : Commons.Color.foreground
  readonly property color dim: Qt.darker(foreground, 1.45)
  readonly property color faint: Qt.darker(foreground, 1.7)
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family
  readonly property var formatLocale: Qt.locale(Commons.I18n.formatLocale)
  readonly property bool blocked: errorKind === "auth" || errorKind === "forbidden"
  readonly property string bannerKind: keyState === "missing" || keyState === "keyring" ? keyState : (blocked ? errorKind : "")
  readonly property bool showKeyInput: bannerKind === "missing" || bannerKind === "auth" || bannerKind === "forbidden"
  readonly property string statusLine: {
    if (keyState === "loading") {
      return strings.t("status.loading")
    }
    if (errorKind !== "" && !blocked) {
      return strings.t("status." + errorKind)
    }
    return backgroundRefresh ? "" : strings.t("status.paused")
  }

  Commons.Translations {
    id: strings
    directory: Qt.resolvedUrl("i18n")
  }

  function money(cents, currency, decimals) {
    if (root.hideAmounts) {
      return "•••"
    }
    return Payme.formatMoney(cents, currency, {
      decimals: decimals,
      decimalPoint: root.formatLocale.decimalPoint,
      groupSeparator: root.formatLocale.groupSeparator
    })
  }

  function timeText(iso) {
    var date = new Date(iso)
    var today = Payme.isoDay(date) === Payme.isoDay(new Date())
    return date.toLocaleString(root.formatLocale, today ? "HH:mm" : "d MMM")
  }

  function summaryText() {
    if (!root.totalsLoaded) {
      return ""
    }
    var parts = [strings.tn("summary.payments", root.totals.count).arg(Commons.I18n.formatNumber(root.totals.count, 0))]
    if (root.totals.otherCurrencies > 0) {
      parts.push(strings.tn("summary.otherCurrencies", root.totals.otherCurrencies).arg(root.totals.otherCurrencies))
    }
    return parts.join(" · ")
  }

  function open() {
    root.controller.show()
    Qt.callLater(function() {
      if (!root.opened) {
        return
      }
      if (root.showKeyInput) {
        keyField.forceActiveFocus()
      } else {
        keyCatcher.forceActiveFocus()
      }
    })
  }

  function close() {
    root.controller.hide()
    keyField.text = ""
  }

  function toggle() {
    if (root.opened) {
      root.close()
    } else {
      root.open()
    }
  }

  function switchPanel(direction) {
    if (root.bar && typeof root.bar.switchPanelFrom === "function") {
      return root.bar.switchPanelFrom(root.barIdentity, direction)
    }
    return false
  }

  function refresh() {
    if (root.hostWidget) {
      root.hostWidget.refreshAll()
    }
  }

  function openDashboard() {
    if (root.hostWidget) {
      root.hostWidget.openDashboard()
    }
  }

  onShowKeyInputChanged: {
    if (!root.opened) {
      return
    }
    if (root.showKeyInput) {
      keyField.forceActiveFocus()
    } else {
      keyCatcher.forceActiveFocus()
    }
  }

  function submitKey() {
    if (!root.hostWidget || root.savingKey) {
      return
    }
    if (root.hostWidget.saveKey(keyField.text)) {
      keyField.text = ""
    }
  }

  component PlainText: Text {
    textFormat: Text.PlainText
    color: root.foreground
    font.family: root.fontFamily
    font.pixelSize: Style.font.body
    elide: Text.ElideRight
  }

  component Tile: Column {
    property string label: ""
    property string value: ""
    spacing: Style.spacing.xxs

    PlainText {
      width: parent.width
      text: parent.label
      color: root.dim
      font.pixelSize: Style.font.caption
      font.bold: true
    }

    PlainText {
      width: parent.width
      text: parent.value
      font.pixelSize: Style.font.heading
      font.bold: true
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: root.anchorItem
    owner: root.barIdentity
    bar: root.bar
    open: root.opened
    focusTarget: keyCatcher
    contentWidth: panel.fittedContentWidth(Style.space(360))
    contentHeight: panel.fittedContentHeight(contentColumn.implicitHeight, Style.space(560))

    PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }
      onTextKey: function(text) {
        if (text === "r" || text === "R") {
          root.refresh()
        } else if (text === "d" || text === "D") {
          root.openDashboard()
        }
      }

      Flickable {
        id: scrollArea
        anchors.fill: parent
        contentWidth: width
        contentHeight: contentColumn.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        interactive: contentHeight > height

        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

        Column {
          id: contentColumn
          width: scrollArea.width
          spacing: Style.spacing.panelGap

          PanelHero {
            title: "PayMe"
            meta: root.testMode ? strings.t("test") : ""
            detail: root.summaryText()
            foreground: root.foreground
            fontFamily: root.fontFamily

            iconComponent: Component {
              Item {
                implicitWidth: Style.font.display * 1.25
                implicitHeight: implicitWidth * 945 / 1024

                PayMeMark {
                  transformOrigin: Item.TopLeft
                  scale: parent.implicitWidth / 1024
                  brand: root.brandColors && root.bannerKind === ""
                  color: root.bannerKind !== "" ? Commons.Color.urgent : root.foreground
                }
              }
            }

            trailingControl: Component {
              Row {
                spacing: Style.spacing.xs

                PanelActionButton {
                  iconText: "󰑐"
                  tooltipText: strings.t("action.refresh")
                  foreground: root.foreground
                  hoverColor: Commons.Color.accent
                  fontFamily: root.fontFamily
                  onClicked: root.refresh()
                }

                PanelActionButton {
                  iconText: "󰏌"
                  tooltipText: strings.t("action.dashboard")
                  foreground: root.foreground
                  hoverColor: Commons.Color.accent
                  fontFamily: root.fontFamily
                  onClicked: root.openDashboard()
                }
              }
            }
          }

          BorderSurface {
            id: banner
            visible: root.bannerKind !== ""
            width: parent.width
            implicitHeight: bannerColumn.implicitHeight + Style.spacing.xxl * 2
            radius: Style.cornerRadius
            color: Style.hoverFillFor(Commons.Color.urgent, Commons.Color.urgent)
            borderSpec: Border.controlSpec("selected", Commons.Color.urgent, Commons.Color.urgent)

            Column {
              id: bannerColumn
              anchors.centerIn: parent
              width: parent.width - Style.spacing.huge * 2
              spacing: Style.spacing.sm

              PlainText {
                width: parent.width
                text: root.bannerKind === "" ? "" : strings.t("status." + root.bannerKind + ".title")
                color: Commons.Color.urgent
                font.bold: true
              }

              PlainText {
                width: parent.width
                text: root.bannerKind === "" ? "" : strings.t("status." + root.bannerKind + ".detail")
                color: root.foreground
                font.pixelSize: Style.font.caption
                wrapMode: Text.WordWrap
                elide: Text.ElideNone
              }

              Row {
                visible: root.showKeyInput
                width: parent.width
                spacing: Style.spacing.controlGap

                TextField {
                  id: keyField
                  width: parent.width - saveButton.width - parent.spacing
                  password: true
                  enabled: !root.savingKey
                  placeholderText: strings.t("key.placeholder")
                  font.family: root.fontFamily
                  font.pixelSize: Style.font.body
                  foreground: root.foreground
                  onAccepted: root.submitKey()
                  Keys.onEscapePressed: root.close()
                }

                Button {
                  id: saveButton
                  text: root.savingKey ? strings.t("key.saving") : strings.t("key.save")
                  enabled: !root.savingKey && keyField.text.trim() !== ""
                  foreground: root.foreground
                  fontFamily: root.fontFamily
                  bordered: true
                  anchors.verticalCenter: keyField.verticalCenter
                  onClicked: root.submitKey()
                }
              }

              PlainText {
                visible: root.showKeyInput && root.keyError !== ""
                width: parent.width
                text: root.keyError === "" ? "" : strings.t("key.error." + root.keyError)
                color: Commons.Color.urgent
                font.pixelSize: Style.font.caption
                wrapMode: Text.WordWrap
                elide: Text.ElideNone
              }
            }
          }

          Row {
            id: tiles
            visible: root.keyState === "ok" && !root.blocked
            width: parent.width
            spacing: Style.spacing.huge
            readonly property real tileWidth: (width - spacing * 2) / 3

            Tile {
              width: tiles.tileWidth
              label: strings.t("tile.today")
              value: root.totalsLoaded ? root.money(root.totals.today, root.totals.currency, 2) : "–"
            }

            Tile {
              width: tiles.tileWidth
              label: strings.t("tile.week")
              value: root.totalsLoaded ? root.money(root.totals.week, root.totals.currency, Payme.compactDecimals(root.totals.week)) : "–"
            }

            Tile {
              width: tiles.tileWidth
              label: strings.t("tile.month")
              value: root.totalsLoaded ? root.money(root.totals.month, root.totals.currency, Payme.compactDecimals(root.totals.month)) : "–"
            }
          }

          PanelSeparator {
            visible: tiles.visible
            foreground: root.foreground
          }

          PanelSectionHeader {
            visible: tiles.visible
            text: strings.t("recent.title")
            foreground: root.foreground
            fontFamily: root.fontFamily
          }

          PlainText {
            visible: tiles.visible && root.payments.length === 0
            width: parent.width
            text: strings.t("recent.empty")
            color: root.dim
          }

          Column {
            visible: tiles.visible && root.payments.length > 0
            width: parent.width
            spacing: Style.spacing.sm

            Repeater {
              model: root.payments

              delegate: Row {
                id: paymentRow
                required property var modelData
                readonly property string stateText: Payme.isFlagged(modelData.state) ? strings.t("state." + modelData.state) : ""

                width: parent ? parent.width : 0
                spacing: Style.spacing.lg

                PlainText {
                  id: timeLabel
                  width: Style.space(48)
                  text: root.timeText(paymentRow.modelData.at)
                  color: root.dim
                  font.pixelSize: Style.font.bodySmall
                  anchors.verticalCenter: parent.verticalCenter
                }

                Column {
                  width: paymentRow.width - timeLabel.width - amountLabel.width - paymentRow.spacing * 2
                  anchors.verticalCenter: parent.verticalCenter

                  PlainText {
                    width: parent.width
                    text: [paymentRow.modelData.method, paymentRow.modelData.funding === "" ? "" : strings.t("funding." + paymentRow.modelData.funding)].filter(function(part) { return part !== "" }).join(" · ")
                  }

                  PlainText {
                    visible: paymentRow.stateText !== ""
                    width: parent.width
                    text: paymentRow.stateText
                    color: Commons.Color.urgent
                    font.pixelSize: Style.font.caption
                  }
                }

                PlainText {
                  id: amountLabel
                  width: Style.space(84)
                  horizontalAlignment: Text.AlignRight
                  text: root.money(paymentRow.modelData.amount, paymentRow.modelData.currency, 2)
                  font.bold: true
                  font.strikeout: paymentRow.modelData.state === "refunded" || paymentRow.modelData.state === "failed"
                  color: paymentRow.stateText !== "" ? root.dim : root.foreground
                  anchors.verticalCenter: parent.verticalCenter
                }
              }
            }
          }

          PlainText {
            visible: text !== ""
            width: parent.width
            text: root.statusLine
            color: root.errorKind !== "" ? Commons.Color.urgent : root.dim
            font.pixelSize: Style.font.caption
          }

          PlainText {
            width: parent.width
            text: (root.lastUpdated !== "" ? strings.t("updated").arg(new Date(root.lastUpdated).toLocaleString(root.formatLocale, "HH:mm:ss")) + " · " : "") + strings.t("hints")
            color: root.faint
            font.pixelSize: Style.font.caption
          }
        }
      }
    }
  }
}
