/* FirstCall preview: interactive service-area map (vanilla JS + MapLibre GL JS, no API keys).
 *
 * The page holds one <div class="svc-map" data-map="map/" ...>. build.py writes that business's data
 * next to the page:
 *   map/georgia.geojson    Georgia state outline (US Census cartographic boundary, cb_2022_us_state_20m)
 *   map/area.geojson       the covered counties (US Census cb_2022_us_county_20m), one feature each
 *   map/outline.geojson    the outer edge of the covered counties (shared county borders removed)
 *   map/config.json        brand color, the business's towns, and the regional anchor cities
 * Tiles: OpenFreeMap (free, no key, OpenMapTiles schema). MapLibre loads only when the map is near
 * the screen. The visitor's location is asked for ONLY when they press "Check my location".
 */
(function () {
  "use strict";
  var ML_VER = "4.7.1";
  var ML_JS = "https://unpkg.com/maplibre-gl@" + ML_VER + "/dist/maplibre-gl.js";
  var ML_CSS = "https://unpkg.com/maplibre-gl@" + ML_VER + "/dist/maplibre-gl.css";
  var TILES = "https://tiles.openfreemap.org/planet";
  var GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
  var VIEW_BOUNDS = [[-86.45, 30.3], [-80.95, 35.12]];   // Georgia plus the regional anchor cities
  var GA_BOUNDS = [[-85.61, 30.36], [-80.84, 35.0]];      // Georgia alone (narrow screens)

  var box = document.querySelector(".svc-map");
  if (!box) return;
  var base = box.getAttribute("data-map") || "map/";
  var status = box.querySelector(".svc-status");
  var started = false;

  function fallback() {
    box.classList.add("svc-map-off");
  }

  function loadMapLibre(done) {
    if (window.maplibregl) return done();
    var css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = ML_CSS;
    document.head.appendChild(css);
    var s = document.createElement("script");
    s.src = ML_JS;
    s.async = true;
    s.onload = done;
    s.onerror = fallback;
    document.head.appendChild(s);
  }

  function getJSON(name) {
    return fetch(base + name).then(function (r) {
      if (!r.ok) throw new Error(name + " " + r.status);
      return r.json();
    });
  }

  function style() {
    var road = "#2c5869", roadMinor = "#1d4351";
    return {
      version: 8,
      glyphs: GLYPHS,
      sources: {
        omt: {
          type: "vector",
          url: TILES,
          attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> ' +
            '<a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">&copy; OpenMapTiles</a> ' +
            'Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
        }
      },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": "#072733" } },
        { id: "water", type: "fill", source: "omt", "source-layer": "water",
          paint: { "fill-color": "#041a23" } },
        { id: "park", type: "fill", source: "omt", "source-layer": "landcover",
          filter: ["==", ["get", "class"], "wood"], paint: { "fill-color": "#06222c", "fill-opacity": 0.5 } },
        { id: "states", type: "line", source: "omt", "source-layer": "boundary",
          filter: ["all", ["==", ["get", "admin_level"], 4], ["!=", ["get", "maritime"], 1]],
          paint: { "line-color": "#7fa3b0", "line-opacity": 0.35, "line-width": 0.8, "line-dasharray": [3, 2] } },
        { id: "roads-minor", type: "line", source: "omt", "source-layer": "transportation", minzoom: 6,
          filter: ["match", ["get", "class"], ["primary", "secondary"], true, false],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": roadMinor, "line-width": ["interpolate", ["linear"], ["zoom"], 6, 0.4, 10, 1.4] } },
        { id: "roads-trunk", type: "line", source: "omt", "source-layer": "transportation",
          filter: ["match", ["get", "class"], ["trunk"], true, false],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": roadMinor, "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.5, 10, 1.8] } },
        { id: "roads-motorway", type: "line", source: "omt", "source-layer": "transportation",
          filter: ["==", ["get", "class"], "motorway"],
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": road, "line-width": ["interpolate", ["linear"], ["zoom"], 4, 0.8, 7, 1.5, 10, 2.6] } }
      ]
    };
  }

  function addData(map, ga, area, outline, cfg, small) {
    var c = cfg.color;
    map.addSource("ga", { type: "geojson", data: ga });
    map.addSource("area", { type: "geojson", data: area });
    map.addSource("outline", { type: "geojson", data: outline });
    var cities = (cfg.cities || []).filter(function (p) { return !(small && p.lon < -85.65); });   // phones: no label past the edge
    map.addSource("cities", { type: "geojson", data: points(cities) });
    // Towns west of the cluster's center label to the left, the rest to the right, so labels spread outward.
    var towns = (cfg.towns || []).slice();
    var mid = towns.reduce(function (a, t) { return a + t.lon; }, 0) / (towns.length || 1);
    towns.forEach(function (t) { t.west = towns.length > 1 && t.lon < mid - 0.01; });
    map.addSource("towns", { type: "geojson", data: points(towns) });
    map.addSource("label", { type: "geojson", data: points([{ name: "GEORGIA", lon: -83.35, lat: 32.55 }]) });

    // Service area: translucent fill, faint lines between covered counties, glowing outer edge.
    map.addLayer({ id: "area-fill", type: "fill", source: "area", paint: { "fill-color": c, "fill-opacity": 0.34 } });
    map.addLayer({ id: "area-inner", type: "line", source: "area",
      paint: { "line-color": c, "line-width": 1, "line-opacity": 0.55 } });
    map.addLayer({ id: "area-glow", type: "line", source: "outline", layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": c, "line-width": 9, "line-blur": 7, "line-opacity": 0.55 } });
    map.addLayer({ id: "area-edge", type: "line", source: "outline", layout: { "line-join": "round", "line-cap": "round" },
      paint: { "line-color": cfg.edge || c, "line-width": 2.5 } });

    // Georgia outline: crisp white, plus the spaced-out state name.
    map.addLayer({ id: "ga-line", type: "line", source: "ga", layout: { "line-join": "round" },
      paint: { "line-color": "#ffffff", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 2, 9, 2.6] } });
    map.addLayer({ id: "ga-name", type: "symbol", source: "label", maxzoom: 8.5,
      layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 5, 17, 8, 26],
        "text-letter-spacing": 0.9, "text-allow-overlap": true, "text-ignore-placement": true },
      paint: { "text-color": "rgba(255,255,255,0.55)" } });

    // Regional anchor cities (Atlanta largest), then the business's own towns.
    map.addLayer({ id: "city-dot", type: "circle", source: "cities",
      paint: { "circle-color": "#ffffff", "circle-radius": ["case", ["get", "big"], 5.5, 4],
        "circle-stroke-color": "#05202b", "circle-stroke-width": 1.2 } });
    map.addLayer({ id: "town-dot", type: "circle", source: "towns",
      paint: { "circle-color": "#ffffff", "circle-radius": 3.2, "circle-stroke-color": "#05202b", "circle-stroke-width": 1 } });
    var townPaint = { "text-color": "#ffffff", "text-halo-color": "rgba(4,24,32,0.95)", "text-halo-width": 1.6 };
    map.addLayer({ id: "town-name-east", type: "symbol", source: "towns", filter: ["!", ["get", "west"]],
      layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12.5, "text-padding": 1,
        "text-variable-anchor": ["left", "top-left", "bottom-left", "bottom", "top"],
        "text-radial-offset": 0.6, "text-justify": "auto" }, paint: townPaint });
    map.addLayer({ id: "town-name-west", type: "symbol", source: "towns", filter: ["get", "west"],
      layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 12.5, "text-padding": 1,
        "text-variable-anchor": ["right", "bottom-right", "top-right", "bottom", "top"],
        "text-radial-offset": 0.6, "text-justify": "auto" }, paint: townPaint });
    // Anchor cities go on top: MapLibre places later layers first, so Atlanta keeps its label and a nearby town label moves aside.
    map.addLayer({ id: "city-name", type: "symbol", source: "cities",
      layout: { "text-field": ["get", "name"], "text-font": ["case", ["get", "big"], ["literal", ["Noto Sans Bold"]], ["literal", ["Noto Sans Regular"]]],
        "text-size": ["case", ["get", "big"], 17, 14],
        "text-anchor": ["case", ["get", "above"], (small ? "bottom-left" : "bottom"), ["get", "west"], "right", "left"],
        "text-offset": ["case", ["get", "above"], ["literal", small ? [-0.3, -0.5] : [0, -0.6]], ["get", "west"], ["literal", [-0.7, 0]], ["literal", [0.7, 0]]] },
      paint: { "text-color": "#ffffff", "text-halo-color": "rgba(4,24,32,0.9)", "text-halo-width": 1.6 } });
  }

  function points(list) {
    return { type: "FeatureCollection", features: (list || []).map(function (p) {
      return { type: "Feature", properties: { name: p.name, big: !!p.big, west: !!p.west, above: !!p.above },
        geometry: { type: "Point", coordinates: [p.lon, p.lat] } };
    }) };
  }

  // Point-in-polygon (ray casting, even-odd across a polygon's rings).
  function inRing(pt, ring) {
    var x = pt[0], y = pt[1], inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function inArea(pt, area) {
    return area.features.some(function (f) {
      var g = f.geometry, polys = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
      return polys.some(function (rings) {
        var hit = false;
        rings.forEach(function (r) { if (inRing(pt, r)) hit = !hit; });
        return hit;
      });
    });
  }
  function areaBounds(area) {
    var b = [[180, 90], [-180, -90]];
    area.features.forEach(function (f) {
      JSON.stringify(f.geometry.coordinates).replace(/\[(-?[\d.]+),(-?[\d.]+)\]/g, function (m, x, y) {
        x = +x; y = +y;
        b[0][0] = Math.min(b[0][0], x); b[0][1] = Math.min(b[0][1], y);
        b[1][0] = Math.max(b[1][0], x); b[1][1] = Math.max(b[1][1], y);
        return m;
      });
    });
    return b;
  }

  function say(text, kind) {
    if (!status) return;
    status.textContent = text;
    status.className = "svc-status" + (kind ? " " + kind : "");
    status.hidden = false;
  }

  function wireLocate(map, area) {
    var btn = box.querySelector(".svc-locate");
    if (!btn) return;
    var you = null;
    btn.addEventListener("click", function () {
      if (!("geolocation" in navigator)) {
        say("Your browser can't share a location. The map still works.", "warn");
        return;
      }
      btn.disabled = true;
      btn.textContent = "Checking...";
      navigator.geolocation.getCurrentPosition(function (pos) {
        var pt = [pos.coords.longitude, pos.coords.latitude];
        if (!you) {
          var el = document.createElement("div");
          el.className = "svc-you";
          el.innerHTML = "<span></span><b>You</b>";
          you = new maplibregl.Marker({ element: el, anchor: "center" });
        }
        you.setLngLat(pt).addTo(map);
        var b = areaBounds(area);
        b[0][0] = Math.min(b[0][0], pt[0]); b[0][1] = Math.min(b[0][1], pt[1]);
        b[1][0] = Math.max(b[1][0], pt[0]); b[1][1] = Math.max(b[1][1], pt[1]);
        map.fitBounds(b, { padding: { top: 60, bottom: 120, left: 40, right: 60 }, maxZoom: 9, duration: 1200 });
        if (inArea(pt, area)) say("You're in our service area", "ok");
        else say("Outside our main area — send a quick request to confirm", "near");
        btn.disabled = false;
        btn.textContent = "Check my location";
      }, function () {
        say("Location wasn't shared. You can still use the map.", "warn");
        btn.disabled = false;
        btn.textContent = "Check my location";
      }, { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 });
    });
  }

  function start() {
    if (started) return;
    started = true;
    loadMapLibre(function () {
      if (!window.maplibregl || (maplibregl.supported && !maplibregl.supported())) return fallback();
      Promise.all([getJSON("georgia.geojson"), getJSON("area.geojson"), getJSON("outline.geojson"), getJSON("config.json")])
        .then(function (d) {
          var small = box.clientWidth < 520;
          var map = new maplibregl.Map({
            container: box.querySelector(".svc-map-canvas"),
            style: style(),
            bounds: small ? GA_BOUNDS : VIEW_BOUNDS,
            fitBoundsOptions: { padding: small ? { top: 52, bottom: 92, left: 6, right: 6 } : { top: 54, bottom: 58, left: 10, right: 60 } },
            dragRotate: false,
            pitchWithRotate: false,
            attributionControl: { compact: true },
            minZoom: 4.5,
            maxZoom: 11
          });
          map.scrollZoom.disable();
          map.touchZoomRotate.disableRotation();
          map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
          map.on("load", function () {
            addData(map, d[0], d[1], d[2], d[3], small);
            if (small) {   // keep the credit behind its (i) button on phones
              var at = box.querySelector(".maplibregl-ctrl-attrib");
              if (at) at.classList.remove("maplibregl-compact-show");
            }
            box.classList.add("svc-map-ready");
          });
          map.on("error", function (e) { if (window.console) console.warn("map:", e && e.error && e.error.message); });
          wireLocate(map, d[1]);
          window.__svcMap = map;
        })
        .catch(fallback);
    });
  }

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) {
      if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); start(); }
    }, { rootMargin: "600px 0px" });
    io.observe(box);
  } else {
    start();
  }
})();
