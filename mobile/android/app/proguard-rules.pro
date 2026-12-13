# Keep MathGlass JS interface methods for Android export bridge
-keepclassmembers class com.etherealspectrum.mathglass.MainActivity$MathGlassAndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
