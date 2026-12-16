package ru.nstu.lyceum.schedule.ui.components

import android.annotation.SuppressLint
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

private fun mapGosuslugiClassToLyceum(rawGrade: String, rawLetter: String): String {
    val grade = rawGrade.trim().toIntOrNull() ?: return "$rawGrade-$rawLetter"
    val letter = rawLetter.trim().uppercase()
    val letterMap = mapOf(
        "А" to "1", "A" to "1",
        "Б" to "2", "B" to "2",
        "В" to "3",
        "Г" to "4",
        "Д" to "5",
        "Е" to "6", "E" to "6"
    )
    return if (grade in 5..7) {
        "$grade${letter.lowercase()}"
    } else {
        val num = letterMap[letter] ?: letter
        "$grade-$num"
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
fun GosuslugiLoginDialog(
    onSuccess: (fullName: String, className: String) -> Unit,
    onDismiss: () -> Unit
) {
    var isLoading by remember { mutableStateOf(true) }
    var handled by remember { mutableStateOf(false) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false)
    ) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = MaterialTheme.colorScheme.background
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "Госуслуги · Моя школа",
                        style = MaterialTheme.typography.titleMedium
                    )
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, contentDescription = "Закрыть")
                    }
                }

                if (isLoading) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                }

                AndroidView(
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    factory = { ctx ->
                        WebView(ctx).apply {
                            settings.javaScriptEnabled = true
                            settings.domStorageEnabled = true
                            settings.databaseEnabled = true
                            settings.userAgentString =
                                "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36"

                            addJavascriptInterface(object {
                                @JavascriptInterface
                                fun onProfileDetected(name: String, grade: String, letter: String) {
                                    if (handled) return
                                    val cleanName = name.trim()
                                    val mappedClass = mapGosuslugiClassToLyceum(grade, letter)
                                    if (cleanName.isNotEmpty() && mappedClass.isNotEmpty()) {
                                        handled = true
                                        post { onSuccess(cleanName, mappedClass) }
                                    }
                                }
                            }, "ScheduleXYBridge")

                            webChromeClient = WebChromeClient()
                            webViewClient = object : WebViewClient() {
                                override fun onPageFinished(view: WebView?, url: String?) {
                                    isLoading = false
                                    if (url != null && url.contains("gosuslugi.ru/school")) {
                                        view?.evaluateJavascript(
                                            """
                                            (function() {
                                              if (window.__sxyPoll) return;
                                              window.__sxyPoll = setInterval(function() {
                                                var text = document.body ? document.body.innerText : '';
                                                var m = text.match(/(\d{1,2})\s*[«"']?([А-Яа-яA-Za-z])[»"']?\s*класс/);
                                                if (!m) return;
                                                var lines = text.split('\n').map(function(s){return s.trim();}).filter(Boolean);
                                                var idx = lines.findIndex(function(l){ return /(\d{1,2})\s*[«"']?([А-Яа-яA-Za-z])[»"']?\s*класс/.test(l); });
                                                var name = idx > 0 ? lines[idx - 1] : '';
                                                if (name && name.length < 60) {
                                                  clearInterval(window.__sxyPoll);
                                                  ScheduleXYBridge.onProfileDetected(name, m[1], m[2]);
                                                }
                                              }, 800);
                                            })();
                                            """.trimIndent(),
                                            null
                                        )
                                    }
                                }
                            }
                            loadUrl("https://www.gosuslugi.ru/school/portfolio")
                        }
                    }
                )
            }
        }
    }
}
