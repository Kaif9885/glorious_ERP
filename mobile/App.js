import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, Linking, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as FileSystem from "expo-file-system";
import * as Sharing from "expo-sharing";
import { WebView } from "react-native-webview";
import VisitorScreen from "./src/screens/VisitorScreen";

const PORTAL_URL = "https://glorious-erp.onrender.com/";
const PORTAL_HOST = "glorious-erp.onrender.com";
const DOWNLOAD_BRIDGE = `
(function () {
  if (window.__gloriousDownloadBridgeInstalled) return true;
  window.__gloriousDownloadBridgeInstalled = true;
  document.addEventListener('click', function (event) {
    var anchor = event.target && event.target.closest ? event.target.closest('a[download]') : null;
    if (!anchor) return;
    var href = anchor.href || '';
    if (!href.startsWith('blob:') && !href.startsWith('data:')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    fetch(href).then(function (response) { return response.blob(); }).then(function (blob) {
      var reader = new FileReader();
      reader.onloadend = function () {
        var data = String(reader.result || '').split(',')[1] || '';
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'download',
          name: anchor.download || 'glorious-download.html',
          mime: blob.type || 'application/octet-stream',
          base64: data
        }));
      };
      reader.readAsDataURL(blob);
    }).catch(function () {
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'download-error' }));
    });
  }, true);
  return true;
})();
true;
`;

export default function App() {
  const webView = useRef(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [visitorOpen, setVisitorOpen] = useState(false);

  const handleAndroidBack = useCallback(() => {
    if (visitorOpen) {
      setVisitorOpen(false);
      return true;
    }
    if (canGoBack && webView.current) {
      webView.current.goBack();
      return true;
    }
    return false;
  }, [canGoBack, visitorOpen]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", handleAndroidBack);
    return () => subscription.remove();
  }, [handleAndroidBack]);

  const handleNavigation = useCallback((request) => {
    let parsed;
    try {
      parsed = new URL(request.url);
    } catch {
      return false;
    }
    if (parsed.hostname === "glorioushigh-tech-school.netlify.app") {
      setVisitorOpen(true);
      return false;
    }
    if (parsed.hostname === PORTAL_HOST && parsed.protocol === "https:") {
      if (parsed.pathname === "/developer" || parsed.pathname.startsWith("/api/developer")) {
        Alert.alert("Unavailable", "Developer portal is not available in the mobile app.");
        return false;
      }
      return true;
    }
    if (["tel:", "mailto:", "whatsapp:"].some((scheme) => request.url.startsWith(scheme)) || parsed.hostname === "wa.me") {
      Linking.openURL(request.url).catch(() => {});
    } else if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      Linking.openURL(request.url).catch(() => {});
    }
    return false;
  }, []);

  const handleMessage = useCallback(async (event) => {
    let message;
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    if (message.type === "download-error") {
      Alert.alert("Download failed", "Please retry the download from the portal.");
      return;
    }
    if (message.type !== "download" || typeof message.base64 !== "string") return;
    try {
      const safeName = String(message.name || "glorious-download.html").replace(/[^a-zA-Z0-9._-]/g, "_");
      const fileUri = `${FileSystem.documentDirectory}${safeName}`;
      await FileSystem.writeAsStringAsync(fileUri, message.base64, { encoding: FileSystem.EncodingType.Base64 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, { mimeType: message.mime || "application/octet-stream", dialogTitle: "Save Glorious document" });
      } else {
        Alert.alert("Download saved", `File saved in app storage as ${safeName}.`);
      }
    } catch {
      Alert.alert("Download failed", "The document could not be saved on this device.");
    }
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container} edges={["top", "left", "right", "bottom"]}>
        <StatusBar style="light" backgroundColor="#0e1e18" />
        {visitorOpen ? (
          <VisitorScreen onBack={() => setVisitorOpen(false)} />
        ) : (
          <>
            <WebView
          ref={webView}
          source={{ uri: PORTAL_URL }}
          style={styles.webView}
          originWhitelist={["https://*"]}
          javaScriptEnabled
          domStorageEnabled
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          geolocationEnabled
          setSupportMultipleWindows={false}
          allowsBackForwardNavigationGestures
          injectedJavaScriptBeforeContentLoaded={DOWNLOAD_BRIDGE}
          onShouldStartLoadWithRequest={handleNavigation}
          onMessage={handleMessage}
          onNavigationStateChange={(state) => setCanGoBack(state.canGoBack)}
          onLoadStart={() => setLoading(true)}
          onLoadEnd={() => setLoading(false)}
          onError={() => {
            setLoading(false);
            Alert.alert("Connection problem", "Glorious Portal could not be reached. Check your internet and try again.");
          }}
          renderLoading={() => (
            <View style={styles.loading}>
              <ActivityIndicator size="large" color="#f4b52f" />
            </View>
          )}
          startInLoadingState
          pullToRefreshEnabled
        />
        {loading ? <View pointerEvents="none" style={styles.loadingOverlay}><ActivityIndicator size="small" color="#f4b52f" /></View> : null}
          </>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0e1e18" },
  webView: { flex: 1, backgroundColor: "#0e1e18" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#0e1e18" },
  loadingOverlay: { position: "absolute", right: 12, top: 8, padding: 6, borderRadius: 99, backgroundColor: "#10221acc" }
});
