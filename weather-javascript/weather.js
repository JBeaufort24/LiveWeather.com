const STORAGE_KEY = "atmosphere_recent_cities";

// Centralized application state (stores raw metric values for instant unit conversion)
const state = {
  unit: "metric", // "metric" (°C, km/h) or "imperial" (°F, mph)
  location: null,
  weather: null,
  recent: JSON.parse(localStorage.getItem(STORAGE_KEY)) || ["Pretoria", "Paris", "Tokyo"]
};

// DOM References
const searchForm = document.getElementById("search-form");
const cityInput = document.getElementById("city-input");
const recentContainer = document.getElementById("recent-cities");
const statusBanner = document.getElementById("status-banner");
const dashboard = document.getElementById("dashboard");
const unitButtons = document.querySelectorAll(".unit-btn");
const locateBtn = document.getElementById("locate-btn");

// WMO Weather Code Mapper
function decodeWeatherCode(code) {
  if (code === 0) return { label: "Clear Sky", icon: "☀️", theme: "clear" };
  if ([1, 2].includes(code)) return { label: "Partly Cloudy", icon: "⛅", theme: "clear" };
  if (code === 3) return { label: "Overcast", icon: "☁️", theme: "cloudy" };
  if ([45, 48].includes(code)) return { label: "Fog", icon: "🌫️", theme: "cloudy" };
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82].includes(code)) {
    return { label: "Rain Showers", icon: "🌧️", theme: "rain" };
  }
  if ([71, 73, 75, 85, 86].includes(code)) {
    return { label: "Snowfall", icon: "❄️", theme: "cloudy" };
  }
  if ([95, 96, 99].includes(code)) {
    return { label: "Thunderstorm", icon: "⛈️", theme: "storm" };
  }
  return { label: "Variable", icon: "🌤️", theme: "clear" };
}

// Unit Conversion Helpers
function formatTemp(celsius) {
  const value = state.unit === "metric" ? celsius : (celsius * 9) / 5 + 32;
  return `${Math.round(value)}°`;
}

function formatSpeed(kmh) {
  if (state.unit === "metric") return `${Math.round(kmh)} km/h`;
  return `${Math.round(kmh * 0.621371)} mph`;
}

function getCardinalDirection(deg) {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8];
}

// Status & Loading Helpers
function setStatus(message, isError = false) {
  if (!message) {
    statusBanner.classList.add("hidden");
    statusBanner.classList.remove("error");
    return;
  }
  statusBanner.textContent = message;
  statusBanner.classList.remove("hidden");
  statusBanner.classList.toggle("error", isError);
}

// Shared Forecast Fetcher by Coordinates
async function fetchWeatherByCoords(latitude, longitude, placeMeta, saveToRecent = true) {
  dashboard.classList.add("loading");

  try {
    const weatherUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m` +
      `&hourly=temperature_2m,weather_code` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
      `&timezone=auto&forecast_days=7`;

    const weatherRes = await fetch(weatherUrl);
    if (!weatherRes.ok) throw new Error("Forecast data unavailable.");

    const weatherData = await weatherRes.json();

    state.location = {
      name: placeMeta.name,
      country: placeMeta.country || "",
      timezone: weatherData.timezone
    };
    state.weather = weatherData;

    if (saveToRecent && placeMeta.name !== "Current Location") {
      saveRecentCity(placeMeta.name);
    }

    setStatus(null);
    renderDashboard();
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    dashboard.classList.remove("loading");
  }
}

// Forward Geocode by City Name
async function fetchCityWeather(cityName) {
  setStatus(`Loading forecast for ${cityName}...`);

  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityName)}&count=1&language=en&format=json`;
    const geoRes = await fetch(geoUrl);
    if (!geoRes.ok) throw new Error("Geocoding service unavailable.");

    const geoData = await geoRes.json();
    if (!geoData.results || geoData.results.length === 0) {
      throw new Error(`No matching location found for "${cityName}".`);
    }

    const place = geoData.results[0];
    await fetchWeatherByCoords(place.latitude, place.longitude, {
      name: place.name,
      country: place.country || ""
    });
  } catch (err) {
    setStatus(err.message, true);
  }
}

// Browser Geolocation + Reverse Geocoding
function handleUseMyLocation() {
  if (!("geolocation" in navigator)) {
    setStatus("Geolocation is not supported by your browser.", true);
    return;
  }

  setStatus("Requesting your location...");
  locateBtn.disabled = true;

  navigator.geolocation.getCurrentPosition(
    async position => {
      const { latitude, longitude } = position.coords;

      try {
        // Reverse geocode coordinates into a human-readable city/town name
        const revUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`;
        const revRes = await fetch(revUrl);
        const revData = revRes.ok ? await revRes.json() : {};

        const cityName =
          revData.city || revData.locality || revData.principalSubdivision || "Current Location";
        const countryName = revData.countryName || "";

        await fetchWeatherByCoords(
          latitude,
          longitude,
          { name: cityName, country: countryName },
          true
        );
      } catch {
        // Fallback if reverse geocoding fails—weather still loads via coordinates
        await fetchWeatherByCoords(
          latitude,
          longitude,
          { name: "Current Location", country: "" },
          false
        );
      } finally {
        locateBtn.disabled = false;
      }
    },
    error => {
      locateBtn.disabled = false;
      const errorMessages = {
        1: "Location permission denied. Enable location access in your browser settings or search manually.",
        2: "Unable to determine your position right now.",
        3: "Location request timed out. Please try again."
      };
      setStatus(errorMessages[error.code] || "Unable to retrieve your location.", true);
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
  );
}

// Add this event listener alongside your existing listeners
locateBtn.addEventListener("click", handleUseMyLocation);

// Fetch Coordinates & Forecast from Open-Meteo
async function fetchCityWeather(cityName) {
  setStatus(`Loading forecast for ${cityName}...`);
  dashboard.classList.add("loading");

  try {
    // 1. Geocode City Name
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityName)}&count=1&language=en&format=json`;
    const geoRes = await fetch(geoUrl);
    if (!geoRes.ok) throw new Error("Geocoding service unavailable.");

    const geoData = await geoRes.json();
    if (!geoData.results || geoData.results.length === 0) {
      throw new Error(`No matching location found for "${cityName}".`);
    }

    const place = geoData.results[0];

    // 2. Fetch Current, Hourly & Daily Telemetry
    const weatherUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,surface_pressure,wind_speed_10m,wind_direction_10m` +
      `&hourly=temperature_2m,weather_code` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max` +
      `&timezone=auto&forecast_days=7`;

    const weatherRes = await fetch(weatherUrl);
    if (!weatherRes.ok) throw new Error("Forecast data unavailable.");

    const weatherData = await weatherRes.json();

    state.location = {
      name: place.name,
      country: place.country || "",
      timezone: weatherData.timezone
    };
    state.weather = weatherData;

    saveRecentCity(place.name);
    setStatus(null);
    renderDashboard();
  } catch (err) {
    setStatus(err.message, true);
  } finally {
    dashboard.classList.remove("loading");
  }
}

// Render UI from State
function renderDashboard() {
  if (!state.weather || !state.location) return;

  const { current, hourly, daily } = state.weather;
  const condition = decodeWeatherCode(current.weather_code);

  // Apply dynamic weather theme
  document.body.setAttribute("data-weather", condition.theme);

  // Hero Card
  document.getElementById("location-name").textContent =
    `${state.location.name}${state.location.country ? `, ${state.location.country}` : ""}`;
  document.getElementById("local-time").textContent =
    `Local time: ${current.time.replace("T", " ")} (${state.location.timezone})`;
  document.getElementById("current-temp").textContent = formatTemp(current.temperature_2m);
  document.getElementById("condition-icon").textContent = condition.icon;
  document.getElementById("condition-text").textContent = condition.label;
  document.getElementById("high-low").textContent =
    `H: ${formatTemp(daily.temperature_2m_max[0])} · L: ${formatTemp(daily.temperature_2m_min[0])}`;

  // Telemetry Cards
  document.getElementById("feels-like").textContent = formatTemp(current.apparent_temperature);
  document.getElementById("humidity").textContent = `${current.relative_humidity_2m}%`;
  document.getElementById("wind-speed").textContent = formatSpeed(current.wind_speed_10m);
  document.getElementById("wind-dir").textContent =
    `Direction: ${getCardinalDirection(current.wind_direction_10m)} (${current.wind_direction_10m}°)`;
  document.getElementById("pressure").textContent = `${Math.round(current.surface_pressure)} hPa`;

  // Hourly Strip (next 12 entries from current hour index)
  const currentHourPrefix = current.time.slice(0, 13);
  const startIndex = Math.max(
    0,
    hourly.time.findIndex(t => t.startsWith(currentHourPrefix))
  );
  const hourlyHtml = hourly.time
    .slice(startIndex, startIndex + 12)
    .map((timeStr, idx) => {
      const i = startIndex + idx;
      const meta = decodeWeatherCode(hourly.weather_code[i]);
      const hourLabel = timeStr.slice(11, 16);
      return `
        <div class="hour-item">
          <span class="hour-time">${idx === 0 ? "Now" : hourLabel}</span>
          <span>${meta.icon}</span>
          <span class="hour-temp">${formatTemp(hourly.temperature_2m[i])}</span>
        </div>
      `;
    })
    .join("");
  document.getElementById("hourly-strip").innerHTML = hourlyHtml;

  // 7-Day Outlook
  const dailyHtml = daily.time
    .map((dateStr, i) => {
      const meta = decodeWeatherCode(daily.weather_code[i]);
      const dayName =
        i === 0
          ? "Today"
          : new Date(`${dateStr}T00:00:00`).toLocaleDateString("en-US", { weekday: "short" });
      const rainChance = daily.precipitation_probability_max[i] ?? 0;

      return `
        <div class="day-row">
          <span>${dayName}</span>
          <span class="day-desc">${meta.icon} ${meta.label}</span>
          <span class="day-rain">💧 ${rainChance}%</span>
          <span class="day-temps">
            ${formatTemp(daily.temperature_2m_max[i])}
            <span class="day-low">/ ${formatTemp(daily.temperature_2m_min[i])}</span>
          </span>
        </div>
      `;
    })
    .join("");
  document.getElementById("daily-list").innerHTML = dailyHtml;
}

// Recent Cities Persistence
function saveRecentCity(city) {
  const filtered = state.recent.filter(item => item.toLowerCase() !== city.toLowerCase());
  state.recent = [city, ...filtered].slice(0, 5);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.recent));
  renderRecentChips();
}

function renderRecentChips() {
  recentContainer.innerHTML = state.recent
    .map(city => `<button type="button" class="chip" data-city="${city}">${city}</button>`)
    .join("");
}

// Event Listeners
searchForm.addEventListener("submit", e => {
  e.preventDefault();
  const query = cityInput.value.trim();
  if (!query) return;
  fetchCityWeather(query);
  cityInput.value = "";
});

recentContainer.addEventListener("click", e => {
  const chip = e.target.closest(".chip");
  if (chip) fetchCityWeather(chip.dataset.city);
});

unitButtons.forEach(btn => {
  btn.addEventListener("click", () => {
    if (btn.dataset.unit === state.unit) return;
    document.querySelector(".unit-btn.active").classList.remove("active");
    btn.classList.add("active");
    state.unit = btn.dataset.unit;
    renderDashboard();
  });
});

// Initialize
renderRecentChips();
fetchCityWeather(state.recent[0] || "Pretoria");
