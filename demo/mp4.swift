// 찍은 화면과 자막 그림을 1920x1080 H.264 MP4로 묶는다. film.mjs가 부른다: mp4 plan.json
import AVFoundation
import ImageIO

struct Scene: Decodable { let bg: String; let from, to, speed: Double }
struct Frame: Decodable { let file: String; let t: Double }
struct Plan: Decodable { let out, wav, frame: String; let x, y, w, h: Int; let scenes: [Scene]; let frames: [Frame] }

let fps = 30.0, W = 1920, H = 1080
let plan = try JSONDecoder().decode(Plan.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
func image(_ path: String) -> CGImage {
  guard let s = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil), let i = CGImageSourceCreateImageAtIndex(s, 0, nil) else { fatalError("그림을 못 읽음: \(path)") }
  return i
}
// 영상의 프레임마다 어느 장면의 어느 화면인지
var shots: [(Int, Int)] = []
for (i, s) in plan.scenes.enumerated() {
  for n in 0..<Int(((s.to - s.from) / s.speed * fps).rounded()) {
    let t = s.from + Double(n) / fps * s.speed
    shots.append((i, plan.frames.lastIndex { $0.t <= t } ?? 0))
  }
}

let out = URL(fileURLWithPath: plan.out)
try? FileManager.default.removeItem(at: out)
let writer = try AVAssetWriter(outputURL: out, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let color = [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2, AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2]
let video = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W, AVVideoHeightKey: H, AVVideoColorPropertiesKey: color,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 8_000_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoMaxKeyFrameIntervalKey: 60]])
let pixels = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
let audio = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 128_000])
let wav = AVURLAsset(url: URL(fileURLWithPath: plan.wav)), reader = try AVAssetReader(asset: wav)
let track = try await wav.loadTracks(withMediaType: .audio)[0]
let pcm = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM])
reader.add(pcm); writer.add(video); writer.add(audio)
guard reader.startReading(), writer.startWriting() else { fatalError("\(String(describing: writer.error ?? reader.error))") }
writer.startSession(atSourceTime: .zero)

let done = DispatchGroup(), rgb = CGColorSpace(name: CGColorSpace.sRGB)! // 값을 바꾸지 않고 넣어야 브라우저와 유튜브에서 원래 색으로 보인다
done.enter()
var n = 0, bg: (Int, CGImage)?, shot: (Int, CGImage)?
video.requestMediaDataWhenReady(on: DispatchQueue(label: "video")) {
  while video.isReadyForMoreMediaData {
    guard n < shots.count else { video.markAsFinished(); done.leave(); return }
    autoreleasepool {
      let (s, f) = shots[n]
      if bg?.0 != s { bg = (s, image(plan.scenes[s].bg)) }
      if shot?.0 != f { shot = (f, image(plan.frames[f].file)) }
      var buffer: CVPixelBuffer?
      CVPixelBufferPoolCreatePixelBuffer(nil, pixels.pixelBufferPool!, &buffer)
      CVPixelBufferLockBaseAddress(buffer!, [])
      let c = CGContext(data: CVPixelBufferGetBaseAddress(buffer!), width: W, height: H, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer!),
        space: rgb, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
      c.draw(bg!.1, in: CGRect(x: 0, y: 0, width: W, height: H))
      c.draw(shot!.1, in: CGRect(x: plan.x, y: H - plan.y - plan.h, width: plan.w, height: plan.h))
      CVPixelBufferUnlockBaseAddress(buffer!, [])
      guard pixels.append(buffer!, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: CMTimeScale(fps))) else { fatalError("\(String(describing: writer.error))") }
    }
    n += 1
  }
}
done.enter()
audio.requestMediaDataWhenReady(on: DispatchQueue(label: "audio")) {
  while audio.isReadyForMoreMediaData {
    guard let b = pcm.copyNextSampleBuffer() else { audio.markAsFinished(); done.leave(); return }
    audio.append(b)
  }
}
await withCheckedContinuation { c in done.notify(queue: .global()) { c.resume() } }
await writer.finishWriting()
guard writer.status == .completed else { fatalError("\(String(describing: writer.error))") }

// 완성본을 다시 열어 길이와 형식을 적고, 장면마다 가운데 한 프레임을 뽑는다
let movie = AVURLAsset(url: out), v = try await movie.loadTracks(withMediaType: .video)[0], size = try await v.load(.naturalSize)
let codec = try await v.load(.formatDescriptions)[0].mediaSubType.rawValue, rate = try await v.load(.nominalFrameRate), seconds = try await movie.load(.duration).seconds
print(String(format: "%.1f초, %.0fx%.0f, %.0ffps, 코덱 %@, 소리 %d줄", seconds, size.width, size.height, rate, codec == kCMVideoCodecType_H264 ? "H.264" : "\(codec)", try await movie.loadTracks(withMediaType: .audio).count))
let grab = AVAssetImageGenerator(asset: movie)
grab.requestedTimeToleranceBefore = .zero; grab.requestedTimeToleranceAfter = .zero
var start = 0.0
for (i, s) in plan.scenes.enumerated() {
  let long = (s.to - s.from) / s.speed, at = start + long * 0.7
  let frame = try await grab.image(at: CMTime(seconds: at, preferredTimescale: 600)).image
  let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: "\(plan.frame)\(i + 1).png") as CFURL, "public.png" as CFString, 1, nil)!
  CGImageDestinationAddImage(d, frame, nil); CGImageDestinationFinalize(d)
  print(String(format: "장면 %d: %.1f~%.1f초", i + 1, start, start + long))
  start += long
}
