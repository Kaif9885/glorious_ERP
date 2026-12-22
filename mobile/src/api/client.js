import { Platform } from "react-native";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

const TOKEN_KEY = "ghsc_mobile_token";
const BASE_URL_KEY = "ghsc_api_base_url";

function detectDefaultBaseUrl() {
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/+$/, "");
  }
  const hostUri = Constants.expoConfig?.hostUri || Constants.manifest2?.extra?.expoClient?.hostUri;
  if (typeof hostUri === "string" && hostUri.includes(":")) {
    const host = hostUri.split(":")[0];
    if (host && host !== "localhost" && host !== "127.0.0.1") {
      return `http://${host}:3000`;
    }
  }
  if (Platform.OS === "android") {
    return "http://10.0.2.2:3000";
  }
  return "http://localhost:3000";
}

let cachedToken = null;
let cachedBaseUrl = null;

async function storageGet(key) {
  if (Platform.OS === "web" && typeof window !== "undefined" && window.localStorage) {
    return window.localStorage.getItem(key);
  }
  return await SecureStore.getItemAsync(key);
}

async function storageSet(key, value) {
  if (Platform.OS === "web" && typeof window !== "undefined" && window.localStorage) {
    if (value === null || value === "") window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    return;
  }
  if (value === null || value === "") {
    await SecureStore.deleteItemAsync(key);
  } else {
    await SecureStore.setItemAsync(key, value);
  }
}

export async function getApiBaseUrl() {
  if (cachedBaseUrl) return cachedBaseUrl;
  const saved = await storageGet(BASE_URL_KEY);
  cachedBaseUrl = (saved || detectDefaultBaseUrl()).replace(/\/+$/, "");
  return cachedBaseUrl;
}

export async function setApiBaseUrl(nextUrl) {
  const cleaned = String(nextUrl || "").trim().replace(/\/+$/, "");
  cachedBaseUrl = cleaned || detectDefaultBaseUrl();
  await storageSet(BASE_URL_KEY, cleaned ? cachedBaseUrl : "");
  return cachedBaseUrl;
}

export async function getAuthToken() {
  if (cachedToken !== null) return cachedToken;
  cachedToken = (await storageGet(TOKEN_KEY)) || "";
  return cachedToken;
}

export async function setAuthToken(token) {
  cachedToken = token || "";
  await storageSet(TOKEN_KEY, cachedToken);
}

export async function apiRequest(path, options = {}) {
  const baseUrl = await getApiBaseUrl();
  const token = await getAuthToken();
  const headers = {
    "Content-Type": "application/json",
    "X-Client-Type": "mobile",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  };

  let response;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20_000);
  try {
    response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
      signal: options.signal || controller.signal
    });
  } catch (networkError) {
    const isTimeout = networkError?.name === "AbortError";
    const error = new Error(
      isTimeout
        ? "Request timed out. Please check your connection and try again."
        : `Cannot reach server at ${baseUrl}. Make sure the backend is running and your phone/emulator uses the right Server URL.`
    );
    error.status = isTimeout ? 408 : 0;
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    const error = new Error(data.error || `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }

  return data;
}
