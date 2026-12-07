import Foundation
import Capacitor
import UniformTypeIdentifiers

/**
 * Receives files that other apps share or open with CloudTAK, copies them into
 * the app's temporary directory and hands them to the web layer for import.
 */
@objc(ShareIntakePlugin)
public class ShareIntakePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ShareIntakePlugin"
    public let jsName = "ShareIntake"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getPending", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "upload", returnType: CAPPluginReturnPromise)
    ]

    private let queue = DispatchQueue(label: "io.cloudtak.app.share-intake")
    private var pending: [[String: Any]] = []

    private var sharedDir: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("Shared", isDirectory: true)
    }

    override public func load() {
        let dir = sharedDir
        queue.async {
            try? FileManager.default.removeItem(at: dir)
        }

        NotificationCenter.default.addObserver(self, selector: #selector(handleOpenURL(_:)), name: .capacitorOpenURL, object: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func handleOpenURL(_ notification: Notification) {
        guard let object = notification.object as? [String: Any],
              let url = object["url"] as? URL,
              url.isFileURL else { return }

        queue.async { [weak self] in
            guard let self else { return }

            do {
                let file = try self.copy(url)
                self.pending.append(file)
                self.notifyListeners("shareReceived", data: [:])
            } catch {
                CAPLog.print("ShareIntake: failed to receive \(url.lastPathComponent): \(error.localizedDescription)")
            }
        }
    }

    @objc func getPending(_ call: CAPPluginCall) {
        queue.async { [weak self] in
            let files = self?.pending ?? []
            self?.pending.removeAll()
            call.resolve(["files": files])
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let file = sharedFile(call.getString("path")) else {
            call.reject("path is not a shared file")
            return
        }

        queue.async {
            try? FileManager.default.removeItem(at: file.deletingLastPathComponent())
            call.resolve()
        }
    }

    /// Stream a shared file to the server as a multipart upload without loading it into memory
    @objc func upload(_ call: CAPPluginCall) {
        guard let file = sharedFile(call.getString("path")),
              let target = call.getString("url"),
              let url = URL(string: target) else {
            call.reject("path and url are required")
            return
        }

        let id = call.getString("id") ?? ""
        let method = call.getString("method") ?? "PUT"
        let mimeType = call.getString("mimeType") ?? "application/octet-stream"
        let headers = call.getObject("headers") ?? [:]

        queue.async { [weak self] in
            guard let self else { return }

            let boundary = "----CloudTAK\(UUID().uuidString.replacingOccurrences(of: "-", with: ""))"
            let body: URL

            do {
                body = try self.multipartBody(file: file, boundary: boundary, mimeType: mimeType)
            } catch {
                call.reject("Upload failed: \(error.localizedDescription)")
                return
            }

            var request = URLRequest(url: url)
            request.httpMethod = method
            request.timeoutInterval = 300

            for (key, value) in headers {
                if let value = value as? String, key.lowercased() != "content-type" {
                    request.setValue(value, forHTTPHeaderField: key)
                }
            }

            request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

            let observer = ProgressObserver()

            let task = URLSession.shared.uploadTask(with: request, fromFile: body) { data, response, error in
                observer.observation?.invalidate()
                try? FileManager.default.removeItem(at: body)

                if let error {
                    call.reject("Upload failed: \(error.localizedDescription)")
                    return
                }

                call.resolve([
                    "status": (response as? HTTPURLResponse)?.statusCode ?? 0,
                    "body": data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                ])
            }

            observer.observation = task.progress.observe(\.fractionCompleted) { [weak self] progress, _ in
                self?.notifyListeners("uploadProgress", data: [
                    "id": id,
                    "percent": Int(progress.fractionCompleted * 100)
                ])
            }

            task.resume()
        }
    }

    private final class ProgressObserver {
        var observation: NSKeyValueObservation?
    }

    // URLSession only streams an upload from disk when the whole request body is a single file
    private func multipartBody(file: URL, boundary: String, mimeType: String) throws -> URL {
        let body = file.deletingLastPathComponent().appendingPathComponent("\(UUID().uuidString).multipart")
        let filename = file.lastPathComponent.replacingOccurrences(of: "\"", with: "%22")

        let prefix = "--\(boundary)\r\n"
            + "Content-Disposition: form-data; name=\"file\"; filename=\"\(filename)\"\r\n"
            + "Content-Type: \(mimeType)\r\n\r\n"
        let suffix = "\r\n--\(boundary)--\r\n"

        guard FileManager.default.createFile(atPath: body.path, contents: Data(prefix.utf8)) else {
            throw CocoaError(.fileWriteUnknown)
        }

        do {
            let input = try FileHandle(forReadingFrom: file)
            defer { try? input.close() }

            let output = try FileHandle(forWritingTo: body)
            defer { try? output.close() }

            try output.seekToEnd()

            while true {
                let wrote: Bool = try autoreleasepool {
                    guard let chunk = try input.read(upToCount: 1024 * 1024), !chunk.isEmpty else { return false }
                    try output.write(contentsOf: chunk)
                    return true
                }

                if !wrote { break }
            }

            try output.write(contentsOf: Data(suffix.utf8))
        } catch {
            try? FileManager.default.removeItem(at: body)
            throw error
        }

        return body
    }

    // Resolves the file:// URL of a received file, or nil when it is outside the shared directory
    private func sharedFile(_ path: String?) -> URL? {
        guard let path, let url = URL(string: path), url.isFileURL else { return nil }

        let file = url.standardizedFileURL
        let parent = file.deletingLastPathComponent()
        guard parent.deletingLastPathComponent().path == sharedDir.standardizedFileURL.path else { return nil }

        return file
    }

    private func copy(_ url: URL) throws -> [String: Any] {
        let scoped = url.startAccessingSecurityScopedResource()
        defer {
            if scoped { url.stopAccessingSecurityScopedResource() }
        }

        let dir = sharedDir.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)

        let dest = dir.appendingPathComponent(url.lastPathComponent)

        var coordinationError: NSError?
        var copyError: Error?

        NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &coordinationError) { readable in
            do {
                try FileManager.default.copyItem(at: readable, to: dest)
            } catch {
                copyError = error
            }
        }

        if let error = coordinationError ?? copyError {
            try? FileManager.default.removeItem(at: dir)
            throw error
        }

        removeInboxCopy(url)

        let size = (try? dest.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
        let mimeType = UTType(filenameExtension: dest.pathExtension)?.preferredMIMEType ?? "application/octet-stream"

        return [
            "path": dest.absoluteString,
            "name": dest.lastPathComponent,
            "mimeType": mimeType,
            "size": size
        ]
    }

    // Files that are not opened in place are first copied by iOS into Documents/Inbox
    private func removeInboxCopy(_ url: URL) {
        guard let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else { return }

        let inbox = documents.appendingPathComponent("Inbox", isDirectory: true).standardizedFileURL.path
        if url.standardizedFileURL.path.hasPrefix(inbox + "/") {
            try? FileManager.default.removeItem(at: url)
        }
    }
}
