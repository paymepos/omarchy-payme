import QtQuick
import QtQuick.Shapes

// The PayMe two-card mark, drawn from the logo's SVG paths so it stays sharp at any size.
Shape {
  id: root

  property color color: "white"
  property bool brand: true

  readonly property string backPath: "M685.14 517.787L114.682 659.66C56.4022 674.231 0 630.159 0 569.995V234.399C0 191.936 28.9609 154.926 70.1676 144.735L640.536 2.77265C698.816 -11.7096 755.307 32.363 755.307 92.5269V428.122C755.307 470.586 726.346 507.596 685.14 517.876V517.787Z"
  readonly property string frontTopPath: "M268.691 621.308L1024 433.396V365.812C1024 305.738 967.596 261.576 909.227 276.058L338.769 417.93C297.562 428.211 268.602 465.221 268.602 507.685V621.218L268.691 621.308Z"
  readonly property string frontBottomPath: "M1024 532.355L268.688 720.267V842.562C268.688 902.637 325.089 946.798 383.458 932.316L953.917 790.443C995.124 780.163 1024.09 743.153 1024.09 700.689V532.445L1024 532.355Z"

  width: 1024
  height: 945
  preferredRendererType: Shape.CurveRenderer

  ShapePath {
    strokeWidth: -1
    fillColor: root.brand ? "#e659c1f8" : Qt.rgba(root.color.r, root.color.g, root.color.b, 0.45)
    PathSvg { path: root.backPath }
  }

  ShapePath {
    strokeWidth: -1
    fillColor: root.color
    fillGradient: root.brand ? topGradient : null
    PathSvg { path: root.frontTopPath }
  }

  ShapePath {
    strokeWidth: -1
    fillColor: root.color
    fillGradient: root.brand ? bottomGradient : null
    PathSvg { path: root.frontBottomPath }
  }

  LinearGradient {
    id: topGradient
    x1: 1024; y1: 935; x2: 982; y2: 231
    GradientStop { position: 0; color: "#bf1e54f8" }
    GradientStop { position: 0.35; color: "#bf4d2fd4" }
    GradientStop { position: 1; color: "#bf0e2e7a" }
  }

  LinearGradient {
    id: bottomGradient
    x1: 1024; y1: 935; x2: 982; y2: 231
    GradientStop { position: 0; color: "#bf1e54f8" }
    GradientStop { position: 0.35; color: "#bf4d2fd4" }
    GradientStop { position: 1; color: "#bf0e2e7a" }
  }
}
