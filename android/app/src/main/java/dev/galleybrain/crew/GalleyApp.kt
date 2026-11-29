package dev.galleybrain.crew

import android.app.Application
import dev.galleybrain.crew.ditto.MeshRepository

class GalleyApp : Application() {
    lateinit var mesh: MeshRepository
        private set

    override fun onCreate() {
        super.onCreate()
        mesh = MeshRepository(this).also { it.open() }
    }
}
