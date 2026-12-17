package ru.nstu.lyceum.schedule.data.api

import okhttp3.Dns
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/**
 * DNS-over-HTTPS (DoH) resolver using 1.1.1.1 / 8.8.8.8 directly by IP,
 * bypassing system DNS (e.g. custom/blocked DNS) with fallback to Dns.SYSTEM.
 */
object DohDns : Dns {
    private data class CacheEntry(val addresses: List<InetAddress>, val expiresAt: Long)
    private val cache = ConcurrentHashMap<String, CacheEntry>()
    private const val TTL_MS = 5 * 60 * 1000L

    override fun lookup(hostname: String): List<InetAddress> {
        val now = System.currentTimeMillis()
        val cached = cache[hostname]
        if (cached != null && cached.expiresAt > now) {
            return cached.addresses
        }

        val dohResult = resolveViaDoh("https://1.1.1.1/dns-query?name=$hostname&type=A")
            ?: resolveViaDoh("https://8.8.8.8/resolve?name=$hostname&type=A")

        if (!dohResult.isNullOrEmpty()) {
            cache[hostname] = CacheEntry(dohResult, now + TTL_MS)
            return dohResult
        }

        return Dns.SYSTEM.lookup(hostname).sortedBy { it !is Inet4Address }
    }

    private fun resolveViaDoh(urlStr: String): List<InetAddress>? {
        return try {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                setRequestProperty("Accept", "application/dns-json")
                connectTimeout = 3000
                readTimeout = 3000
            }
            if (conn.responseCode in 200..299) {
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                val json = JSONObject(body)
                val answers = json.optJSONArray("Answer") ?: return null
                val list = mutableListOf<InetAddress>()
                for (i in 0 until answers.length()) {
                    val ans = answers.getJSONObject(i)
                    if (ans.optInt("type") == 1) { // A record
                        val ip = ans.optString("data")
                        if (ip.isNotBlank()) {
                            list.add(InetAddress.getByName(ip))
                        }
                    }
                }
                list.takeIf { it.isNotEmpty() }
            } else {
                null
            }
        } catch (_: Exception) {
            null
        }
    }
}
