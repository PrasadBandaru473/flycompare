import UIKit
import Capacitor
import CapApp_SPM   // module that contains MMTScraperPlugin

// Why this exists:
// Capacitor does NOT reliably auto-discover plugins that live inside the
// CapApp-SPM Swift package — nothing references MMTScraperPlugin at compile
// time, so the linker dead-strips the class and the runtime scan never finds
// it. The symptom is the JS error: `"MMTScraper" plugin is not implemented on ios`.
//
// Registering the instance explicitly here fixes both halves of that problem:
//   1. `MMTScraperPlugin()` is a hard compile-time reference, so the class
//      survives linking.
//   2. `registerPluginInstance` registers it directly (unlike
//      `registerPluginType`, which is a no-op while autoRegisterPlugins is on).
//
// Main.storyboard's root view controller points at this class instead of the
// stock CAPBridgeViewController.
class MMTBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(MMTScraperPlugin())
    }
}
