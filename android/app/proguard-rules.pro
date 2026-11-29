# Required by the Ditto SDK (docs/ditto-notes.md §4, Kotlin install guide):
# JNI bindings and presence/serialization reflection, plus the TLS platform verifier.
-keep class com.ditto.** { *; }
-keep, includedescriptorclasses class org.rustls.platformverifier.** { *; }

# kotlinx.serialization models
-keepclassmembers @kotlinx.serialization.Serializable class dev.galleybrain.crew.** {
    *** Companion;
    kotlinx.serialization.KSerializer serializer(...);
}
