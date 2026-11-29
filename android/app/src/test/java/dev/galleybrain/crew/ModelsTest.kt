package dev.galleybrain.crew

import dev.galleybrain.crew.data.Note
import dev.galleybrain.crew.data.Question
import dev.galleybrain.crew.data.galleyJson
import org.junit.Assert.assertEquals
import org.junit.Test

// Documents written by other platforms (Node probe, iOS) must decode here, including extra fields.
class ModelsTest {
    @Test fun decodesNoteFromNodePeerWithUnknownFields() {
        val json = """{"_id":"n1","body":"Trolley 3 brake sticking","kind":"incident","zone":"fwd-galley",
            "createdAt":1764460800000,"author":{"name":"Probe A","deviceName":"Probe A","platform":"node"},"futureField":true}"""
        val n = galleyJson.decodeFromString<Note>(json)
        assertEquals("Trolley 3 brake sticking", n.body)
        assertEquals(1764460800000L, n.createdAt)
        assertEquals("node", n.author.platform)
    }

    @Test fun decodesQuestionWithClaimsMapAndMissingSeat() {
        val json = """{"_id":"q1","text":"Where is the AED?","zone":"aft-galley","createdAt":1764460800000,
            "status":"answering","askedBy":{"name":"Sam","deviceName":"iPhone","platform":"ios"},"claims":{"pi-galley-1":1764460801000}}"""
        val q = galleyJson.decodeFromString<Question>(json)
        assertEquals("", q.seat)
        assertEquals(1764460801000L, q.claims["pi-galley-1"])
        assertEquals("answering", q.status)
    }
}
