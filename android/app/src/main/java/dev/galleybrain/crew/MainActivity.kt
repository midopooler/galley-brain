package dev.galleybrain.crew

import android.Manifest
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import com.ditto.kotlin.transports.DittoSyncPermissions
import dev.galleybrain.crew.ui.GalleyRoot
import dev.galleybrain.crew.ui.GalleyTheme
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {

    private val mesh get() = (application as GalleyApp).mesh

    // After the user answers, Ditto must be told to re-check permissions (§4), then sync can start.
    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            mesh.refreshPermissions()
            lifecycleScope.launch { mesh.startSync() }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // Demo devices act as relays; keep the screen on while the app is in front.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContent {
            GalleyTheme {
                GalleyRoot(mesh = mesh, onProfileReady = ::requestPermissionsThenSync)
            }
        }
    }

    /** Asks only for what's still missing (Ditto's helper + notifications for the foreground service). */
    private fun requestPermissionsThenSync() {
        val missing = DittoSyncPermissions(this).missingPermissions().toMutableList()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            missing += Manifest.permission.POST_NOTIFICATIONS
        }
        if (missing.isEmpty()) lifecycleScope.launch { mesh.startSync() }
        else permissionLauncher.launch(missing.toTypedArray())
    }
}
