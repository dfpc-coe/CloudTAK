// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "CloudtakShareIntake",
    platforms: [.iOS(.v16)],
    products: [
        .library(
            name: "CloudtakShareIntake",
            targets: ["ShareIntakePlugin"])
    ],
    dependencies: [
        .package(name: "capacitor-ios", path: "../../../ios/App/CapApp-SPM/symlinks/capacitor-ios")
    ],
    targets: [
        .target(
            name: "ShareIntakePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-ios")
            ],
            path: "ios/Sources/ShareIntakePlugin")
    ]
)
