// 애플 온디바이스 AI(FoundationModels)로 거시 흐름 글을 한 번 더 읽는 두 번째 검토자.
// 비용 0원 · 글이 맥 밖으로 나가지 않음. 문단마다 "근거 없는 단정·과장·투자 권유"를 찾아 JSON 으로 남긴다.
//   swift scripts/macro/mac/review_fm.swift STORY.json OUT.json
import Foundation
import FoundationModels

@Generable
struct Verdict {
    @Guide(description: "문제가 없으면 true")
    var ok: Bool
    @Guide(description: "문제가 있으면 어떤 표현이 왜 문제인지 한 문장. 없으면 빈 문자열")
    var reason: String
}

let args = CommandLine.arguments
guard args.count >= 3, let data = FileManager.default.contents(atPath: args[1]),
      let story = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
    print("사용법: review_fm.swift STORY.json OUT.json"); exit(2)
}
guard case .available = SystemLanguageModel.default.availability else {
    print("애플 온디바이스 AI를 쓸 수 없습니다: \(SystemLanguageModel.default.availability)"); exit(3)
}

var items: [(String, String)] = [("lede", story["lede"] as? String ?? "")]
for (i, b) in (story["blocks"] as? [[String: Any]] ?? []).enumerated() where (b["type"] as? String) == "p" {
    items.append(("blocks[\(i)]", b["text"] as? String ?? ""))
}
for (i, t) in (story["narration"] as? [String] ?? []).enumerated() { items.append(("narration[\(i)]", t)) }

let rules = """
너는 경제 콘텐츠 검토자다. 숫자가 맞는지는 이미 다른 프로그램이 확인했다. 너는 표현만 본다.
다음이 있으면 문제다: 1) 근거 없이 미래를 단정함 2) 과장된 공포·흥분 표현 3) 특정 종목 매수·매도 권유
4) 해석을 사실처럼 단정함. '~로 읽을 수 있다', '~에 가깝다'처럼 해석임을 밝힌 문장은 문제가 아니다.
"""
var results: [[String: Any]] = []
for (where_, text) in items where !text.isEmpty {
    let session = LanguageModelSession(instructions: rules)
    do {
        let r = try await session.respond(to: "검토할 문장: \(text)", generating: Verdict.self)
        results.append(["where": where_, "ok": r.content.ok, "reason": r.content.reason])
        print(r.content.ok ? "✓ \(where_)" : "✗ \(where_): \(r.content.reason)")
    } catch {
        results.append(["where": where_, "ok": NSNull(), "reason": "검토 실패: \(error)"])
        print("? \(where_): \(error)")
    }
}
let flagged = results.filter { ($0["ok"] as? Bool) == false }.count
let out: [String: Any] = ["reviewer": "Apple FoundationModels (on-device)", "checked": results.count,
                          "flagged": flagged, "items": results,
                          "checked_at": ISO8601DateFormatter().string(from: Date())]
let json = try JSONSerialization.data(withJSONObject: out, options: [.prettyPrinted, .sortedKeys])
FileManager.default.createFile(atPath: args[2], contents: json)
print("검토 \(results.count)문장 · 지적 \(flagged)건")
