import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "Model.js" as Model

// Leapmotor panel: status header, quick actions, climate, windows and a
// one-time timed fast-cooling. Every action funnels through the bar widget's
// runCli so there is a single writer (omarchy-leapmotor) and a single status
// refresh path.
Panel {
  id: root
  moduleName: "local.leapmotor"
  ipcTarget: "local.leapmotor"
  manageIpc: false

  property var anchorItem: null
  property var hostWidget: null
  // The bar widget instance; live state + the CLI runner.
  property var status: null
  readonly property var barIdentity: hostWidget || root

  readonly property color foreground: bar ? bar.foreground : Color.foreground
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family
  readonly property color dim: Qt.darker(foreground, 1.55)

  readonly property var state: status ? status.state : null
  readonly property bool known: state && state.ok === true
  readonly property bool busy: status ? status.commandRunning === true : false
  readonly property bool unlocked: known && state.locked === false

  // Timed climate input. A Dropdown of 15-minute stops from the model keeps
  // the value valid without typing.
  property string timedAt: ""
  property string timedFeedback: ""
  property string actionFeedback: ""

  readonly property var timeOptions: Model.timeOptions()
  readonly property string timedPreview: Model.nextOccurrenceText(timedAt)

  // Read the pending timed job from the CLI whenever the panel opens.
  property var timedState: null
  readonly property bool timedPending: timedState && timedState.unit ? true : false

  function refreshTimed() {
    if (timedProc.running) return
    timedProc.running = true
  }

  function applyTimed(raw) {
    var data = Model.parseJson(raw)
    root.timedState = data
  }

  onOpenedChanged: {
    if (!opened) return
    if (status) status.refresh()
    refreshTimed()
    actionFeedback = ""
    timedFeedback = ""
  }

  function run(args, message) {
    if (!status) return
    if (actionFeedback !== "" && actionFeedback.indexOf("Sent") !== 0) actionFeedback = ""
    root.actionFeedback = message || ""
    status.runCli(args)
  }

  // Called back by the bar widget when a CLI action exits.
  function showResult(exitCode, output) {
    var text = Model.commandResultText(output)
    actionFeedback = text
    root.refreshTimed()
    Qt.callLater(function() { if (opened) root.refreshTimed() })
  }

  function scheduleCool() {
    if (!Model.validTime(timedAt)) {
      timedFeedback = "Pick a time first"
      return
    }
    if (!status) return
    timedFeedback = "Scheduling " + timedPreview + "…"
    status.runCli(["schedule-cool", timedAt])
    // The result lands in showResult; refreshTimed inside it will update the
    // pending line. A short follow-up read covers the write races.
    Qt.callLater(function() { root.refreshTimed() })
    timedCancelWait.restart()
  }

  function cancelTimed() {
    if (!status) return
    timedFeedback = "Cancelling…"
    status.runCli(["cancel-timed"])
    timedCancelWait.restart()
  }

  Timer {
    id: timedCancelWait
    interval: 1500
    onTriggered: root.refreshTimed()
  }

  Process {
    id: timedProc
    command: ["omarchy-leapmotor", "timed-status"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.applyTimed(text)
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: root.anchorItem
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: keyCatcher
    contentWidth: panel.fittedContentWidth(Style.space(360))
    contentHeight: panel.fittedContentHeight(column.implicitHeight, Style.space(620))

    PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      onCloseRequested: root.close()

      Column {
        id: column
        width: parent.width
        spacing: Style.space(12)

        // ---------------------------------------------------------- hero
        PanelHero {
          width: parent.width
          title: "Leapmotor"
          meta: root.known
            ? "B10 · " + Model.socText(root.state) + " · " + Model.rangeText(root.state)
              + " · updated " + Model.ageText(root.state)
            : "No data from Mate"
          foreground: root.foreground
          fontFamily: root.fontFamily
          iconComponent: Component {
            Text {
              text: "󰚩"
              color: root.foreground
              font.family: root.fontFamily
              font.pixelSize: Style.font.display
            }
          }
        }

        // ---------------------------------------------------------- status
        Row {
          width: parent.width
          spacing: Style.space(8)

          Text {
            textFormat: Text.PlainText
            text: root.known
              ? (root.unlocked ? "UNLOCKED" : "Locked")
                + " · " + (root.state.plug_text || "unplugged")
                + (root.state.charging ? " · charging" : "")
            : "Mate has no car frame yet"
            color: root.unlocked ? Color.urgent : root.dim
            font.family: root.fontFamily
            font.pixelSize: Style.font.body
          }
        }

        PanelSeparator {}

        // ---------------------------------------------------------- quick
        PanelSectionHeader { text: "QUICK" }

        Flow {
          width: parent.width
          spacing: Style.space(6)

          Button {
            text: "Lock"
            bordered: true
            enabled: !root.busy && root.unlocked
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["lock"], "Locking…")
          }

          Button {
            text: "Unlock"
            bordered: true
            enabled: !root.busy && root.known && !root.unlocked
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["unlock"], "Unlocking…")
          }

          Button {
            text: "Trunk"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["trunk", "open"], "Opening trunk…")
          }

          Button {
            text: "Find car"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["find"], "Finding car…")
          }
        }

        // ---------------------------------------------------------- climate
        PanelSectionHeader { text: "CLIMATE" }

        Flow {
          width: parent.width
          spacing: Style.space(6)

          Button {
            text: "Auto"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["ac", "auto"], "A/C auto…")
          }

          Button {
            text: "Cool"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["ac", "cool"], "Fast cooling…")
          }

          Button {
            text: "Vent"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["ac", "vent"], "Ventilation…")
          }

          Button {
            text: "A/C off"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["ac", "off"], "A/C off…")
          }
        }

        // Temperature stepper — target 18..32 °C.
        Row {
          width: parent.width
          spacing: Style.space(8)

          property int target: root.known && root.state.climate_target_c
            ? Math.round(Number(root.state.climate_target_c)) : 22

          Text {
            textFormat: Text.PlainText
            anchors.verticalCenter: parent.verticalCenter
            text: "Temp"
            color: root.dim
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
          }

          Button {
            text: "−"
            bordered: true
            enabled: !root.busy && parent.target > 18
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["temp", String(parent.target - 1)], "Temp " + (parent.target - 1) + "°C…")
          }

          Text {
            textFormat: Text.PlainText
            anchors.verticalCenter: parent.verticalCenter
            text: parent.target + "°C"
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.subtitle
          }

          Button {
            text: "+"
            bordered: true
            enabled: !root.busy && parent.target < 32
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["temp", String(parent.target + 1)], "Temp " + (parent.target + 1) + "°C…")
          }
        }

        // ---------------------------------------------------------- windows
        PanelSectionHeader { text: "WINDOWS" }

        Flow {
          width: parent.width
          spacing: Style.space(6)

          Button {
            text: "Vent 20%"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["windows", "20"], "Windows 20%…")
          }

          Button {
            text: "Close"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["windows", "0"], "Windows closing…")
          }

          Button {
            text: "Sunshade"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["sunshade", "open"], "Sunshade…")
          }

          Button {
            text: "Shade close"
            bordered: true
            enabled: !root.busy
            foreground: root.foreground
            fontFamily: root.fontFamily
            onClicked: root.run(["sunshade", "close"], "Sunshade closing…")
          }
        }

        // ---------------------------------------------------------- timed
        PanelSectionHeader { text: "TIMED FAST COOLING" }

        Row {
          width: parent.width
          spacing: Style.space(8)

          Dropdown {
            id: timeDropdown
            width: Style.space(110)
            label: "Start cooling at"
            value: root.timedAt
            options: root.timeOptions
            foreground: root.foreground
            accent: Color.accent
            fontFamily: root.fontFamily
            onChanged: function(value) {
              root.timedAt = value
              root.timedFeedback = ""
            }
          }

          Column {
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.space(2)

            Text {
              textFormat: Text.PlainText
              visible: root.timedPreview !== ""
              text: root.timedPreview
              color: root.dim
              font.family: root.fontFamily
              font.pixelSize: Style.font.caption
            }

            Row {
              spacing: Style.space(6)

              Button {
                text: "Schedule"
                bordered: true
                enabled: !root.busy && Model.validTime(root.timedAt)
                foreground: Model.validTime(root.timedAt) ? root.foreground : root.dim
                fontFamily: root.fontFamily
                onClicked: root.scheduleCool()
              }

              Button {
                text: "Cancel"
                bordered: true
                visible: root.timedPending
                foreground: Color.urgent
                fontFamily: root.fontFamily
                onClicked: root.cancelTimed()
              }
            }
          }
        }

        Text {
          width: parent.width
          visible: root.timedPending
          textFormat: Text.PlainText
          text: root.timedPending
            ? "Pending: fast cooling at " + String(root.timedState.at || "?")
              + " (machine timer)"
            : ""
          color: root.dim
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
        }

        Text {
          width: parent.width
          visible: root.timedFeedback !== ""
          textFormat: Text.PlainText
          text: root.timedFeedback
          color: root.dim
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
          wrapMode: Text.WordWrap
        }

        // ---------------------------------------------------------- footer
        Text {
          width: parent.width
          visible: root.actionFeedback !== ""
          textFormat: Text.PlainText
          text: root.actionFeedback
          color: root.actionFeedback.indexOf("Sent") === 0 ? Color.accent : root.dim
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
          wrapMode: Text.WordWrap
        }

        Button {
          width: parent.width
          text: "Open Mate web UI"
          bordered: true
          foreground: root.foreground
          fontFamily: root.fontFamily
          onClicked: {
            if (root.status) root.status.openWebUi()
            root.close()
          }
        }
      }
    }
  }
}
