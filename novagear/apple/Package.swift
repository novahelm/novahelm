// swift-tools-version: 6.0
import PackageDescription

// NovaGear's Mac menu bar app, in the same shape as NovaLink's (novalink/apple): a kit with
// the agent client and the text the menu shows, and the app around it, drawn with the shared
// NovaUI building blocks like the other Nova menus.
let package = Package(
    name: "NovaGear",
    platforms: [.macOS(.v15)],
    products: [
        .library(name: "NovaGearKit", targets: ["NovaGearKit"]),
        .executable(name: "NovaGearApp", targets: ["NovaGearApp"]),
    ],
    dependencies: [
        .package(path: "../../novaui"),
        // Updates for the downloaded app.
        .package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.10.0"),
    ],
    targets: [
        .target(name: "NovaGearKit"),
        .executableTarget(
            name: "NovaGearApp",
            dependencies: ["NovaGearKit", .product(name: "NovaUI", package: "novaui"), .product(name: "Sparkle", package: "Sparkle")],
            // The bundle keeps Sparkle.framework in Contents/Frameworks.
            linkerSettings: [.unsafeFlags(["-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks"])]
        ),
        .testTarget(name: "NovaGearKitTests", dependencies: ["NovaGearKit"]),
    ]
)
