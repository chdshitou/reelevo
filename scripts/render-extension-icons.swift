#!/usr/bin/env swift
//
//  render-extension-icons.swift
//  Pocket Evo 全平台主图标生成器（CoreGraphics 矢量精绘）
//
//  设计主题：「午夜放映厅 · 35mm 胶片盘 + 鎏金放映镜头」
//  一次性输出：
//  1) 浏览器扩展图标：public/icons/icon-{16,32,48,128}.png
//  2) macOS AppIcon（Apple HIG 824/1024 超椭圆留白 + 立体投影，彻底告别白底套娃框）
//  3) iOS AppIcon（1024x1024 满幅无白边，由 iOS 系统裁切圆角）与启动页 LargeIcon
//

import AppKit
import CoreGraphics
import Foundation

// MARK: - 颜色辅助

func rgba(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1.0) -> CGColor {
  CGColor(srgbRed: r / 255.0, green: g / 255.0, blue: b / 255.0, alpha: a)
}

let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!

func makeGradient(_ colors: [(CGColor, CGFloat)]) -> CGGradient {
  let cgColors = colors.map { $0.0 } as CFArray
  var locations = colors.map { $0.1 }
  return CGGradient(colorsSpace: colorSpace, colors: cgColors, locations: &locations)!
}

/// 生成 Apple 风格连续曲率超椭圆（Squircle）路径
func squirclePath(in rect: CGRect, cornerRadius: CGFloat) -> CGPath {
  if cornerRadius <= 0 {
    return CGPath(rect: rect, transform: nil)
  }
  // 使用连续平滑贝塞尔近似 Apple Continuous Corner
  let path = CGMutablePath()
  let minSide = min(rect.width, rect.height)
  let r = min(cornerRadius, minSide * 0.5)
  let k: CGFloat = 0.55228475 // 圆弧控制点系数，叠加超椭圆拉伸
  let c = r * 1.08
  let left = rect.minX
  let right = rect.maxX
  let bottom = rect.minY
  let top = rect.maxY

  path.move(to: CGPoint(x: left + c, y: top))
  path.addLine(to: CGPoint(x: right - c, y: top))
  path.addCurve(
    to: CGPoint(x: right, y: top - c),
    control1: CGPoint(x: right - c * (1 - k), y: top),
    control2: CGPoint(x: right, y: top - c * (1 - k))
  )
  path.addLine(to: CGPoint(x: right, y: bottom + c))
  path.addCurve(
    to: CGPoint(x: right - c, y: bottom),
    control1: CGPoint(x: right, y: bottom + c * (1 - k)),
    control2: CGPoint(x: right - c * (1 - k), y: bottom)
  )
  path.addLine(to: CGPoint(x: left + c, y: bottom))
  path.addCurve(
    to: CGPoint(x: left, y: bottom + c),
    control1: CGPoint(x: left + c * (1 - k), y: bottom),
    control2: CGPoint(x: left, y: bottom + c * (1 - k))
  )
  path.addLine(to: CGPoint(x: left, y: top - c))
  path.addCurve(
    to: CGPoint(x: left + c, y: top),
    control1: CGPoint(x: left, y: top - c * (1 - k)),
    control2: CGPoint(x: left + c * (1 - k), y: top)
  )
  path.closeSubpath()
  return path
}

/// 圆角三角形（放映播放棱镜）
func roundedPlayTrianglePath(center: CGPoint, radius: CGFloat, cornerRadius: CGFloat) -> CGPath {
  // 视觉重心微向右偏移，使等边三角形在圆环内居中平衡
  let cx = center.x + radius * 0.08
  let cy = center.y
  let p1 = CGPoint(x: cx + radius * 0.96, y: cy)
  let p2 = CGPoint(x: cx - radius * 0.62, y: cy + radius * 0.88)
  let p3 = CGPoint(x: cx - radius * 0.62, y: cy - radius * 0.88)

  let path = CGMutablePath()
  let mid12 = CGPoint(x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5)
  path.move(to: mid12)
  path.addArc(tangent1End: p2, tangent2End: p3, radius: cornerRadius)
  path.addArc(tangent1End: p3, tangent2End: p1, radius: cornerRadius)
  path.addArc(tangent1End: p1, tangent2End: p2, radius: cornerRadius)
  path.closeSubpath()
  return path
}

enum IconVariant {
  case iosFullBleed   // 1024x1024 满幅直角（系统裁切超椭圆）
  case macSquircle    // macOS 824/1024 超椭圆 + 外投影
  case extensionBadge // 浏览器扩展圆角方块（满幅带圆角，适配 16~128px）
}

/// 核心矢量绘制（坐标系：左下角 (0,0)，右上角 (size,size)）
func drawCinemaIcon(ctx: CGContext, size: Int, variant: IconVariant) {
  let s = CGFloat(size)
  ctx.clear(CGRect(x: 0, y: 0, width: s, height: s))
  ctx.setAllowsAntialiasing(true)
  ctx.setShouldAntialias(true)

  // 1. 计算底板区域与圆角
  let cardRect: CGRect
  let cardRadius: CGFloat
  switch variant {
  case .iosFullBleed:
    cardRect = CGRect(x: 0, y: 0, width: s, height: s)
    cardRadius = 0
  case .macSquircle:
    let pad = s * (100.0 / 1024.0)
    cardRect = CGRect(x: pad, y: pad, width: s - pad * 2, height: s - pad * 2)
    cardRadius = cardRect.width * 0.225
  case .extensionBadge:
    let pad = size <= 32 ? 0.0 : s * 0.02
    cardRect = CGRect(x: pad, y: pad, width: s - pad * 2, height: s - pad * 2)
    cardRadius = cardRect.width * 0.225
  }

  let cardPath = squirclePath(in: cardRect, cornerRadius: cardRadius)

  // macOS 桌面图标外投影
  if variant == .macSquircle {
    ctx.saveGState()
    ctx.setShadow(
      offset: CGSize(width: 0, height: -s * 0.024),
      blur: s * 0.055,
      color: rgba(4, 7, 15, 0.52)
    )
    ctx.addPath(cardPath)
    ctx.setFillColor(rgba(16, 20, 29, 1.0))
    ctx.fillPath()
    ctx.restoreGState()
  }

  // 2. 裁剪进底板内部绘制午夜放映厅背景
  ctx.saveGState()
  ctx.addPath(cardPath)
  ctx.clip()

  // 深邃午夜蓝黑主底色渐变（左上偏深海蓝 → 右下黑曜石）
  let bgGrad = makeGradient([
    (rgba(30, 39, 60), 0.0),
    (rgba(17, 22, 35), 0.52),
    (rgba(9, 12, 20), 1.0),
  ])
  ctx.drawLinearGradient(
    bgGrad,
    start: CGPoint(x: cardRect.minX, y: cardRect.maxY),
    end: CGPoint(x: cardRect.maxX, y: cardRect.minY),
    options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
  )

  let center = CGPoint(x: cardRect.midX, y: cardRect.midY)
  let u = cardRect.width // 内部归一化尺度基准

  // 暖珊瑚银幕聚光灯氛围晕染（左上）
  let coralGlow = makeGradient([
    (rgba(242, 118, 102, 0.34), 0.0),
    (rgba(228, 91, 79, 0.12), 0.55),
    (rgba(228, 91, 79, 0.0), 1.0),
  ])
  ctx.drawRadialGradient(
    coralGlow,
    startCenter: CGPoint(x: cardRect.minX + u * 0.24, y: cardRect.maxY - u * 0.22),
    startRadius: 0,
    endCenter: CGPoint(x: cardRect.minX + u * 0.24, y: cardRect.maxY - u * 0.22),
    endRadius: u * 0.72,
    options: []
  )

  // 鎏金放映机逆光氛围（右下）
  let goldGlow = makeGradient([
    (rgba(246, 196, 83, 0.22), 0.0),
    (rgba(246, 196, 83, 0.0), 1.0),
  ])
  ctx.drawRadialGradient(
    goldGlow,
    startCenter: CGPoint(x: cardRect.maxX - u * 0.18, y: cardRect.minY + u * 0.18),
    startRadius: 0,
    endCenter: CGPoint(x: cardRect.maxX - u * 0.18, y: cardRect.minY + u * 0.18),
    endRadius: u * 0.58,
    options: []
  )

  // 3. 放映机暖金聚光晕（柔和径向过渡，无生硬几何切边）
  if size >= 48 {
    let beamGlow = makeGradient([
      (rgba(255, 216, 138, 0.22), 0.0),
      (rgba(242, 132, 116, 0.09), 0.5),
      (rgba(242, 132, 116, 0.0), 1.0),
    ])
    ctx.drawRadialGradient(
      beamGlow,
      startCenter: CGPoint(x: center.x + u * 0.14, y: center.y + u * 0.04),
      startRadius: 0,
      endCenter: CGPoint(x: center.x + u * 0.22, y: center.y + u * 0.06),
      endRadius: u * 0.48,
      options: []
    )
  }

  // 4. 左下延伸出的 35mm 胶片飘带（突出「胶片入袋 Pocket」动感；极小尺寸 <=24 自动省略保清晰）
  let reelRadius = u * (size <= 24 ? 0.38 : 0.345)
  let reelCenter = CGPoint(x: center.x, y: center.y + (size <= 24 ? 0 : u * 0.01))

  if size >= 32 {
    ctx.saveGState()
    let ribbon = CGMutablePath()
    ribbon.move(to: CGPoint(x: cardRect.minX - u * 0.04, y: cardRect.minY + u * 0.16))
    ribbon.addCurve(
      to: CGPoint(x: reelCenter.x - reelRadius * 0.15, y: reelCenter.y - reelRadius * 0.89),
      control1: CGPoint(x: cardRect.minX + u * 0.14, y: cardRect.minY + u * 0.11),
      control2: CGPoint(x: reelCenter.x - reelRadius * 0.65, y: reelCenter.y - reelRadius * 0.96)
    )
    ctx.addPath(ribbon)
    ctx.setLineCap(.round)
    ctx.setLineWidth(u * 0.105)
    ctx.setStrokeColor(rgba(222, 82, 71, 0.94))
    ctx.strokePath()

    // 真实 35mm 胶片上下双排齿孔 + 画幅窗格
    if size >= 64 {
      let steps = 4
      for i in 0..<steps {
        let t = CGFloat(i) / CGFloat(steps)
        let hx = cardRect.minX + u * (0.065 + t * 0.215)
        let hy = cardRect.minY + u * (0.144 + t * 0.017)
        // 中央胶片画幅暗窗
        if i < steps - 1 {
          let frameRect = CGRect(x: hx - u * 0.012, y: hy - u * 0.020, width: u * 0.044, height: u * 0.040)
          let framePath = CGPath(roundedRect: frameRect, cornerWidth: u * 0.006, cornerHeight: u * 0.006, transform: nil)
          ctx.addPath(framePath)
          ctx.setFillColor(rgba(16, 21, 34, 0.72))
          ctx.fillPath()
        }
        // 上下双排胶片齿孔
        for dy in [-u * 0.036, u * 0.036] {
          let sprocket = CGRect(x: hx - u * 0.009, y: hy + dy - u * 0.006, width: u * 0.018, height: u * 0.012)
          let spPath = CGPath(roundedRect: sprocket, cornerWidth: u * 0.003, cornerHeight: u * 0.003, transform: nil)
          ctx.addPath(spPath)
          ctx.setFillColor(rgba(12, 16, 26, 0.92))
          ctx.fillPath()
        }
      }
    }
    ctx.restoreGState()
  }

  // 5. 35mm 电影胶片盘主体（立体投影 + 珊瑚绯红金属渐变外盘）
  ctx.saveGState()
  ctx.setShadow(
    offset: CGSize(width: 0, height: -u * 0.03),
    blur: u * 0.075,
    color: rgba(0, 0, 0, 0.58)
  )
  let outerDiscRect = CGRect(
    x: reelCenter.x - reelRadius,
    y: reelCenter.y - reelRadius,
    width: reelRadius * 2,
    height: reelRadius * 2
  )
  ctx.fillEllipse(in: outerDiscRect)
  ctx.restoreGState()

  // 胶片盘金属珊瑚渐变填充
  ctx.saveGState()
  ctx.addEllipse(in: outerDiscRect)
  ctx.clip()
  let reelGrad = makeGradient([
    (rgba(255, 174, 158), 0.0),
    (rgba(242, 120, 106), 0.36),
    (rgba(218, 71, 61), 0.78),
    (rgba(168, 43, 39), 1.0),
  ])
  ctx.drawLinearGradient(
    reelGrad,
    start: CGPoint(x: outerDiscRect.minX + u * 0.08, y: outerDiscRect.maxY),
    end: CGPoint(x: outerDiscRect.maxX - u * 0.08, y: outerDiscRect.minY),
    options: []
  )
  ctx.restoreGState()

  // 胶片盘高光金属外圈描边
  ctx.saveGState()
  ctx.setLineWidth(max(1.0, u * 0.010))
  ctx.setStrokeColor(rgba(255, 224, 214, 0.56))
  ctx.strokeEllipse(in: outerDiscRect.insetBy(dx: u * 0.005, dy: u * 0.005))
  ctx.restoreGState()

  // 6. 胶片盘环绕镂空孔（8 颗经典电影胶片盘透光孔，大中尺寸清晰呈现电影机械美感）
  let innerLensRadius = reelRadius * (size <= 24 ? 0.66 : 0.58)
  if size >= 32 {
    let sprocketOrbit = (reelRadius + innerLensRadius) * 0.505
    let sprocketRadius = reelRadius * 0.115
    let count = 8
    for i in 0..<count {
      let angle = CGFloat(i) * (.pi * 2.0 / CGFloat(count)) + (.pi / 8.0)
      let sx = reelCenter.x + cos(angle) * sprocketOrbit
      let sy = reelCenter.y + sin(angle) * sprocketOrbit
      let holeRect = CGRect(
        x: sx - sprocketRadius,
        y: sy - sprocketRadius,
        width: sprocketRadius * 2,
        height: sprocketRadius * 2
      )
      ctx.saveGState()
      ctx.addEllipse(in: holeRect)
      ctx.setFillColor(rgba(16, 21, 34, 0.92))
      ctx.fillPath()

      // 镂空孔内壁下沿微高光
      ctx.setLineWidth(max(0.8, u * 0.005))
      ctx.setStrokeColor(rgba(255, 210, 198, 0.32))
      ctx.strokeEllipse(in: holeRect)
      ctx.restoreGState()
    }
  }

  // 7. 中心深海蓝宝石放映镜头仓
  let lensRect = CGRect(
    x: reelCenter.x - innerLensRadius,
    y: reelCenter.y - innerLensRadius,
    width: innerLensRadius * 2,
    height: innerLensRadius * 2
  )
  ctx.saveGState()
  ctx.addEllipse(in: lensRect)
  ctx.clip()
  let lensGrad = makeGradient([
    (rgba(32, 42, 66), 0.0),
    (rgba(16, 21, 34), 0.6),
    (rgba(9, 12, 21), 1.0),
  ])
  ctx.drawLinearGradient(
    lensGrad,
    start: CGPoint(x: lensRect.minX, y: lensRect.maxY),
    end: CGPoint(x: lensRect.maxX, y: lensRect.minY),
    options: []
  )

  // 镜头玻璃弧形反光
  if size >= 48 {
    let glossRect = CGRect(
      x: lensRect.minX - innerLensRadius * 0.15,
      y: lensRect.midY + innerLensRadius * 0.08,
      width: innerLensRadius * 2.1,
      height: innerLensRadius * 1.4
    )
    ctx.setFillColor(rgba(255, 255, 255, 0.06))
    ctx.fillEllipse(in: glossRect)
  }
  ctx.restoreGState()

  // 镜头金色内圈环
  ctx.saveGState()
  ctx.setLineWidth(max(1.0, u * 0.011))
  ctx.setStrokeColor(rgba(246, 196, 83, 0.55))
  ctx.strokeEllipse(in: lensRect)
  ctx.restoreGState()

  // 8. 核心鎏金播放棱镜（▶）
  let playRadius = innerLensRadius * (size <= 24 ? 0.58 : 0.52)
  let playPath = roundedPlayTrianglePath(
    center: reelCenter,
    radius: playRadius,
    cornerRadius: playRadius * 0.20
  )

  ctx.saveGState()
  ctx.setShadow(
    offset: CGSize(width: 0, height: -u * 0.012),
    blur: u * 0.04,
    color: rgba(246, 180, 60, 0.52)
  )
  ctx.addPath(playPath)
  ctx.setFillColor(rgba(255, 224, 130, 1.0))
  ctx.fillPath()
  ctx.restoreGState()

  ctx.saveGState()
  ctx.addPath(playPath)
  ctx.clip()
  let playGrad = makeGradient([
    (rgba(255, 250, 224), 0.0),
    (rgba(250, 206, 104), 0.52),
    (rgba(236, 152, 56), 1.0),
  ])
  ctx.drawLinearGradient(
    playGrad,
    start: CGPoint(x: reelCenter.x - playRadius, y: reelCenter.y + playRadius),
    end: CGPoint(x: reelCenter.x + playRadius, y: reelCenter.y - playRadius),
    options: []
  )
  ctx.restoreGState()

  // 9. 底板外缘玻璃高光描边（iOS 满幅模式不画外框，由系统圆角负责）
  ctx.restoreGState() // 退出 cardPath clip

  if variant != .iosFullBleed && size >= 32 {
    ctx.saveGState()
    let borderInset = max(0.5, s * 0.004)
    let strokePath = squirclePath(
      in: cardRect.insetBy(dx: borderInset, dy: borderInset),
      cornerRadius: max(0, cardRadius - borderInset)
    )
    ctx.addPath(strokePath)
    ctx.setLineWidth(max(1.0, s * 0.008))
    ctx.setStrokeColor(rgba(255, 255, 255, 0.14))
    ctx.strokePath()
    ctx.restoreGState()
  }
}

func writePNG(size: Int, variant: IconVariant, to url: URL) throws {
  guard let bitmap = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: size,
    pixelsHigh: size,
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: size * 4,
    bitsPerPixel: 32
  ) else {
    throw NSError(domain: "IconGen", code: 1, userInfo: [NSLocalizedDescriptionKey: "无法分配位图 \(size)x\(size)"])
  }

  NSGraphicsContext.saveGraphicsState()
  guard let nsCtx = NSGraphicsContext(bitmapImageRep: bitmap) else {
    NSGraphicsContext.restoreGraphicsState()
    throw NSError(domain: "IconGen", code: 2, userInfo: [NSLocalizedDescriptionKey: "无法创建图形上下文"])
  }
  NSGraphicsContext.current = nsCtx
  nsCtx.imageInterpolation = .high
  drawCinemaIcon(ctx: nsCtx.cgContext, size: size, variant: variant)
  NSGraphicsContext.restoreGraphicsState()

  guard let png = bitmap.representation(using: .png, properties: [:]) else {
    throw NSError(domain: "IconGen", code: 3, userInfo: [NSLocalizedDescriptionKey: "无法编码 PNG"])
  }
  try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
  try png.write(to: url, options: .atomic)
  print("Generated \(url.path) (\(size)x\(size))")
}

// MARK: - CLI 入口
//
// 用法：
//   swift scripts/render-extension-icons.swift                # 默认一键刷新扩展 + macOS + iOS 全部图标
//   swift scripts/render-extension-icons.swift --ext-only     # 仅刷新扩展 public/icons

let scriptURL = URL(fileURLWithPath: #filePath).standardizedFileURL
let extRoot = scriptURL.deletingLastPathComponent().deletingLastPathComponent()
let safariRoot = extRoot.deletingLastPathComponent().appendingPathComponent("pocket-evo-safari", isDirectory: true)
let extOnly = CommandLine.arguments.contains("--ext-only")

// 1) 浏览器扩展图标（Chrome / Edge / Safari 扩展）
let extIconsDir = extRoot.appendingPathComponent("public/icons", isDirectory: true)
for sz in [16, 32, 48, 128] {
  try writePNG(size: sz, variant: .extensionBadge, to: extIconsDir.appendingPathComponent("icon-\(sz).png"))
}

if !extOnly && FileManager.default.fileExists(atPath: safariRoot.path) {
  // 2) macOS Safari 宿主 App 图标集
  let macAppDir = safariRoot.appendingPathComponent("Pocket Evo 站点导入/Pocket Evo 站点导入", isDirectory: true)
  if FileManager.default.fileExists(atPath: macAppDir.path) {
    let macAppIconSet = macAppDir.appendingPathComponent("Assets.xcassets/AppIcon.appiconset", isDirectory: true)
    let macSpecs: [(String, Int)] = [
      ("mac-icon-16@1x.png", 16),
      ("mac-icon-16@2x.png", 32),
      ("mac-icon-32@1x.png", 32),
      ("mac-icon-32@2x.png", 64),
      ("mac-icon-128@1x.png", 128),
      ("mac-icon-128@2x.png", 256),
      ("mac-icon-256@1x.png", 256),
      ("mac-icon-256@2x.png", 512),
      ("mac-icon-512@1x.png", 512),
      ("mac-icon-512@2x.png", 1024),
    ]
    for (name, px) in macSpecs {
      try writePNG(size: px, variant: .macSquircle, to: macAppIconSet.appendingPathComponent(name))
    }
    try writePNG(size: 256, variant: .macSquircle, to: macAppDir.appendingPathComponent("Resources/Icon.png"))
  }

  // 3) iOS App 图标集与启动页图标
  let iosAppDir = safariRoot.appendingPathComponent("ios/Pocket Evo/Pocket Evo", isDirectory: true)
  if FileManager.default.fileExists(atPath: iosAppDir.path) {
    let iosAppIcon = iosAppDir.appendingPathComponent("Assets.xcassets/AppIcon.appiconset/universal-icon-1024@1x.png")
    try writePNG(size: 1024, variant: .iosFullBleed, to: iosAppIcon)

    let iosLargeIcon = iosAppDir.appendingPathComponent("Assets.xcassets/LargeIcon.imageset/icon-128.png")
    try writePNG(size: 256, variant: .macSquircle, to: iosLargeIcon)

    try writePNG(size: 256, variant: .macSquircle, to: iosAppDir.appendingPathComponent("Resources/Icon.png"))
  }
}
