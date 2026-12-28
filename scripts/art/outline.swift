// Converts the brand lettering to vector outlines so the art never depends on an installed font.
// Typeface: Hanken Grotesk (SIL Open Font License 1.1).
// usage: swift scripts/art/outline.swift <folder with HankenGrotesk-*.ttf> > scripts/art/lettering.json
import CoreText
import Foundation

let dir = CommandLine.arguments[1]
let items: [(String, String, String, Double)] = [
  ("golden", "Golden", "SemiBold", -0.028), ("rod", "rod", "SemiBold", -0.028), ("word", "Goldenrod", "SemiBold", -0.028),
  ("tag", "WRITE. SHAPE. REVISE. SHOOT.", "Regular", 0.16), ("sub", "FOR FILMMAKERS. LOCAL-FIRST.", "Medium", 0.16),
  ("social", "The screenwriting studio for filmmakers.", "Regular", 0),
]
var out: [String: Any] = [:]
for (key, text, weight, track) in items {
  let url = URL(fileURLWithPath: "\(dir)/HankenGrotesk-\(weight).ttf") as CFURL
  let d = (CTFontManagerCreateFontDescriptorsFromURL(url) as! [CTFontDescriptor])[0]
  let font = CTFontCreateWithFontDescriptor(d, 100, nil)
  let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [
    NSAttributedString.Key(kCTFontAttributeName as String): font, NSAttributedString.Key(kCTKernAttributeName as String): track * 100]))
  var glyphs: [[String: Any]] = []
  for run in CTLineGetGlyphRuns(line) as! [CTRun] {
    for i in 0..<CTRunGetGlyphCount(run) {
      var g = CGGlyph(), p = CGPoint.zero, at = 0
      CTRunGetGlyphs(run, CFRangeMake(i, 1), &g); CTRunGetPositions(run, CFRangeMake(i, 1), &p); CTRunGetStringIndices(run, CFRangeMake(i, 1), &at)
      guard let path = CTFontCreatePathForGlyph(font, g, nil) else { continue }
      var s = ""
      func q(_ a: CGPoint) -> String { String(format: "%.2f %.2f", a.x + p.x, -a.y) }
      path.applyWithBlock { e in
        let k = e.pointee.points
        switch e.pointee.type {
        case .moveToPoint: s += "M" + q(k[0])
        case .addLineToPoint: s += "L" + q(k[0])
        case .addQuadCurveToPoint: s += "Q" + q(k[0]) + " " + q(k[1])
        case .addCurveToPoint: s += "C" + q(k[0]) + " " + q(k[1]) + " " + q(k[2])
        case .closeSubpath: s += "Z"
        @unknown default: break
        }
      }
      glyphs.append(["c": String(Array(text)[at]), "d": s])
    }
  }
  out[key] = ["width": CTLineGetTypographicBounds(line, nil, nil, nil) - track * 100, "cap": CTFontGetCapHeight(font), "glyphs": glyphs] as [String: Any]
}
print(String(data: try! JSONSerialization.data(withJSONObject: out, options: [.sortedKeys]), encoding: .utf8)!)
