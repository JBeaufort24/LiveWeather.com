const STORAGE_KEY = "atmoshere-recent-cities";

//Centralzed application state(stores raw metric values for instant unit conversion)
const state = {
  unit:"metric",//"metric"(C/km/h) or "imperial"(F. mph)
  location: null,
  weather: null,
  recent: JSON.parse(localStorage.getltem(STORAGE_KEY)) || 
  ["New York", "Paris", "Tokyo"]
};

//DOM References
const searchForm = document.getElementById("search-form");
const cityInput = document.getElementById("city-input");
const recentContainer = document.getElementById("recent-cities");
const statusBanner = document.getElementById("status-banner");
const dashboard = document.getElementById("dashboard");
const unitBUttons = document.querySelectorAll("unit-btn");