package expo.modules.shazam

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Fallback Shazam module compiled when Apple's ShazamKit Android .aar is not
 * present in modules/shazam/android/libs/.
 */
class ShazamModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Shazam")

    Constants("isAvailable" to false)

    Events("onMatch", "onNoMatch", "onError", "onLevel")

    AsyncFunction("startListening") { _: String? ->
      sendEvent(
        "onError",
        mapOf(
          "code" to "unavailable",
          "message" to "ShazamKit is not included in this build",
        ),
      )
    }

    AsyncFunction("stopListening") {}
  }
}
