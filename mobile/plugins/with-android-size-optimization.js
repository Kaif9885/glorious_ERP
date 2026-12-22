const { withGradleProperties } = require("@expo/config-plugins");

const optimizedProperties = {
  reactNativeArchitectures: "arm64-v8a",
  "android.enableProguardInReleaseBuilds": "true",
  "android.enableShrinkResourcesInReleaseBuilds": "true"
};

module.exports = function withAndroidSizeOptimization(config) {
  return withGradleProperties(config, (configWithProperties) => {
    for (const [key, value] of Object.entries(optimizedProperties)) {
      const existing = configWithProperties.modResults.find(
        (property) => property.type === "property" && property.key === key
      );

      if (existing) existing.value = value;
      else configWithProperties.modResults.push({ type: "property", key, value });
    }

    return configWithProperties;
  });
};
