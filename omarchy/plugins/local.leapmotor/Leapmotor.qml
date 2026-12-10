import QtQuick
import QtQuick.Effects
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui
import "Model.js" as Model

// Leapmotor bar widget: the Mate car mark plus a small lock glyph that reads
// open when the car is unlocked. State comes from `omarchy-leapmotor status
// --json` (a 3 ms read of Mate's last poll frame); commands go through the
// same CLI, which posts to Mate's REST API. The panel is Panel.qml.
BarWidget {
  id: root
  moduleName: "local.leapmotor"

  // Car state, straight from the CLI's JSON.
  property var state: null
  property bool refreshing: false
  property bool commandRunning: false

  readonly property bool known: state && state.ok === true
  readonly property bool unlocked: known && state.locked === false
  readonly property bool stale: !known || state.stale === true

  function refresh() {
    if (statusProc.running) return
    refreshing = true
    statusProc.running = true
  }

  function applyStatus(raw) {
    var data = Model.parseJson(raw)
    if (data) {
      data.lock_text = Model.lockText(data)
      data.plug_text = Model.plugText(data)
      data.climate_text = Model.climateText(data)
    }
    root.state = data
  }

  // Run a CLI subcommand. One action at a time: the server enforces a 10 s
  // cooldown, and the panel disables its buttons while this is true. Returns
  // false when a command is already in flight.
  function runCli(args) {
    if (actionProc.running) return false
    actionProc.command = ["omarchy-leapmotor"].concat(args)
    actionProc.running = true
    root.commandRunning = true
    return true
  }

  function openWebUi() {
    if (root.bar) root.bar.run("xdg-open http://localhost:4000")
  }

  // ------------------------------------------------------------ panel contract
  readonly property bool opened: panelLoader.item ? panelLoader.item.opened === true : false

  function open() {
    if (panelLoader.item) panelLoader.item.open()
  }

  function close() {
    if (panelLoader.item) panelLoader.item.close()
  }

  function closeForPopoutSwitch() {
    if (panelLoader.item) panelLoader.item.closeForPopoutSwitch()
  }

  readonly property bool popoutSwitchClosing: panelLoader.item ? panelLoader.item.popoutSwitchClosing === true : false

  function togglePanel() {
    if (panelLoader.item) panelLoader.item.toggle()
  }

  function injectPanel() {
    var target = panelLoader.item
    if (!target) return
    if ("bar" in target) target.bar = root.bar
    if ("settings" in target) target.settings = root.settings
    if ("anchorItem" in target) target.anchorItem = button
    if ("hostWidget" in target) target.hostWidget = root
    if ("status" in target) target.status = root
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  onBarChanged: injectPanel()
  onSettingsChanged: injectPanel()

  Component.onCompleted: refresh()

  // A parked car's frame moves every ~30 s; one minute is a quiet cadence that
  // still catches a command's effect while the panel is open. The panel also
  // refreshes on open and right after every action.
  Timer {
    id: pollTimer
    interval: 60000
    running: true
    repeat: true
    triggeredOnStart: true
    onTriggered: root.refresh()
  }

  Timer {
    id: refreshAfterAction
    interval: 1200
    onTriggered: root.refresh()
  }

  Process {
    id: statusProc
    command: ["omarchy-leapmotor", "status", "--json"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: root.applyStatus(text)
    }
    onExited: function(exitCode) {
      root.refreshing = false
      if (exitCode !== 0) root.state = null
    }
  }

  Process {
    id: actionProc
    running: false
    property string lastResult: ""
    stdout: StdioCollector {
      id: actionOutput
      waitForEnd: true
      onStreamFinished: actionProc.lastResult = text.trim()
    }
    onExited: function(exitCode) {
      root.commandRunning = false
      if (panelLoader.item && panelLoader.item.showResult)
        panelLoader.item.showResult(exitCode, actionProc.lastResult)
      refreshAfterAction.restart()
    }
  }

  IpcHandler {
    target: "local.leapmotor"

    function refresh(): void { root.broadcast("refresh") }
    function open(): void { root.open() }
    function close(): void { root.close() }
    function show(): void { root.open() }
    function hide(): void { root.close() }
    function toggle(): void { root.togglePanel() }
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

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: ""
    labelVisible: false
    hasVisualContent: true
    horizontalMargin: 6
    verticalPadding: 5
    keepSpace: true
    tooltipText: root.tooltip

    Row {
      anchors.centerIn: parent
      spacing: Style.space(3)

      // The car mark, tinted to the theme foreground. The asset is
      // monochrome, so a colourisation pass (the trick Tray.qml uses for
      // symbolic icons) keeps it legible on every theme.
      Item {
        width: Style.bar.iconSlot
        height: Style.bar.iconSlot
        anchors.verticalCenter: parent.verticalCenter

        Image {
          id: markImage
          anchors.fill: parent
          anchors.margins: Math.round(Style.bar.iconSlot * 0.14)
          source: Qt.resolvedUrl("assets/mate-icon.svg")
          sourceSize.width: Math.round(Math.max(1, width) * Screen.devicePixelRatio)
          sourceSize.height: Math.round(Math.max(1, height) * Screen.devicePixelRatio)
          fillMode: Image.PreserveAspectFit
          visible: false
        }

        MultiEffect {
          anchors.fill: markImage
          source: markImage
          colorization: 1.0
          colorizationColor: root.bar ? root.bar.foreground : Color.foreground
          opacity: root.stale ? 0.55 : 1.0
        }
      }

      // Lock glyph: open when unlocked, "?" when the data is stale, hidden
      // while locked so the bar stays quiet.
      Text {
        anchors.verticalCenter: parent.verticalCenter
        visible: root.unlocked || root.stale
        text: root.stale ? "?" : "󰌾"
        color: root.bar ? (root.unlocked ? Color.urgent : Qt.darker(root.bar.foreground, 1.6)) : Color.urgent
        font.family: root.bar ? root.bar.fontFamily : Style.font.family
        font.pixelSize: Style.font.caption
      }
    }

    onPressed: function(button) {
      root.togglePanel()
    }
  }

  readonly property string tooltip: {
    if (!root.known) return "Leapmotor — no data from Mate"
    return [Model.socText(root.state) + " · " + Model.rangeText(root.state),
            Model.lockText(root.state) + (root.state.charging ? " · charging" : ""),
            "updated " + Model.ageText(root.state)].join("\n")
  }
}
