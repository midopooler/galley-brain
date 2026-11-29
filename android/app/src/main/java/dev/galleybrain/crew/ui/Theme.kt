package dev.galleybrain.crew.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

// Night-flight palette: dark navy, amber accent (dim cabin friendly). Phase 3 adds a light/day mode.
val Amber = Color(0xFFF5B041)
val Navy = Color(0xFF0B1A2E)
val NavyCard = Color(0xFF13263F)
val Mint = Color(0xFF5DD39E)
val Coral = Color(0xFFFF7A6B)

private val scheme = darkColorScheme(
    primary = Amber,
    onPrimary = Color(0xFF231700),
    primaryContainer = Amber,
    onPrimaryContainer = Color(0xFF231700),
    secondary = Mint,
    secondaryContainer = Color(0xFF2A3F5C),
    onSecondaryContainer = Amber,
    background = Navy,
    surface = Navy,
    surfaceVariant = NavyCard,
    surfaceContainer = NavyCard,
    onBackground = Color(0xFFE8EEF6),
    onSurface = Color(0xFFE8EEF6),
    onSurfaceVariant = Color(0xFFAFC0D6),
    error = Coral,
)

// Larger-than-default type: crew read this at arm's length in a dim galley.
private val type = Typography(
    titleLarge = TextStyle(fontSize = 24.sp, fontWeight = FontWeight.SemiBold),
    titleMedium = TextStyle(fontSize = 19.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontSize = 18.sp, lineHeight = 25.sp),
    bodyMedium = TextStyle(fontSize = 16.sp, lineHeight = 22.sp),
    labelLarge = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.Medium),
    labelMedium = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.Medium),
)

@Composable
fun GalleyTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = scheme, typography = type, content = content)
}
