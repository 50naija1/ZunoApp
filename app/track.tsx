import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, StatusBar, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

const API = "https://zuno.ng/api";
const ORIGIN = "https://zuno.ng";
const SESSION_KEY = "zuno_guest_session";

// Satellite/Hybrid use Esri's free imagery tiles. Turn this on ONLY after you
// have confirmed Esri's terms allow it for Zuno. While false, those two
// options are not shown anywhere.
const SATELLITE_ENABLED = false;

// One place for all timing rules (seconds). Change here, not in the UI.
const LIVE_MAX_AGE = 15;      // "Live location"
const UPDATING_MAX_AGE = 60;  // "Updating location..."
const DELAYED_MAX_AGE = 120;  // "Location update delayed"; beyond this: "may be outdated"
const POLL_MS = 10000;

const C = {
  bg: "#080808", surface: "#111111", border: "#242424", orange: "#f97316",
  green: "#22c55e", amber: "#f59e0b", red: "#ef4444", text: "#ffffff",
  grey1: "#cccccc", grey2: "#888888",
};

const STAGE_TEXT: Record<string, string> = {
  accepted: "Accepted", on_the_way: "On the way", arrived: "Arrived",
  working: "Work in progress", getting_materials: "Getting materials", returning: "Returning",
};
const STAGE_COLOR: Record<string, string> = {
  arrived: C.green, working: C.green, getting_materials: C.amber,
};

type Look = "street" | "detailed" | "night" | "satellite" | "hybrid";
const LOOKS: { key: Look; label: string; icon: any }[] = [
  { key: "street", label: "Street", icon: "map-outline" },
  { key: "detailed", label: "Soft", icon: "business-outline" },
  { key: "night", label: "Night", icon: "moon-outline" },
  ...(SATELLITE_ENABLED
    ? ([
        { key: "satellite", label: "Satellite", icon: "earth-outline" },
        { key: "hybrid", label: "Hybrid", icon: "layers-outline" },
      ] as { key: Look; label: string; icon: any }[])
    : []),
];

const photoUrl = (p?: string | null) => (!p ? null : p.startsWith("http") ? p : `${ORIGIN}${p}`);

// A real GPS fix: finite numbers, in range, and not the 0,0 "null island" default.
const validCoord = (lat: any, lng: any) =>
  typeof lat === "number" && typeof lng === "number" &&
  isFinite(lat) && isFinite(lng) &&
  Math.abs(lat) <= 90 && Math.abs(lng) <= 180 &&
  !(Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001);

// Straight-line distance (approximate). No routing service is used yet.
function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

function ageText(sec: number) {
  if (sec < 10) return "just now";
  if (sec < 60) return `${Math.floor(sec)} sec ago`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} hr ago`;
}

const clockText = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// ─── Map provider layer A: premium vector map (OpenFreeMap + MapLibre) ───────
const MAP_HTML_VECTOR = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css"/>
<script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<style>
*{box-sizing:border-box}
html,body,#map{height:100%;margin:0;background:#111}
.pin{width:52px;height:58px}
.ring{position:absolute;left:2px;top:0;width:48px;height:48px;border-radius:50%;border:3px solid #f97316;background:#2a2a2a;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.55)}
.ring.old{border-color:#888;filter:grayscale(1)}
.ring img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}
.glyph{position:absolute;left:0;top:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:24px}
.tip{position:absolute;left:18px;top:46px;width:0;height:0;border-left:8px solid transparent;border-right:8px solid transparent;border-top:12px solid #f97316}
.tip.old{border-top-color:#888}
.job{width:18px;height:18px;border-radius:50%;background:#22c55e;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5)}
</style></head>
<body><div id="map"></div><script>
function post(m){if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(m);}}
var STYLES={
  street:'https://tiles.openfreemap.org/styles/liberty',
  detailed:'https://tiles.openfreemap.org/styles/bright',
  night:'https://tiles.openfreemap.org/styles/dark'
};
var ESRI='https://services.arcgisonline.com/ArcGIS/rest/services/';
var SAT={version:8,sources:{sat:{type:'raster',tiles:[ESRI+'World_Imagery/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:19,attribution:'Esri, Maxar, Earthstar Geographics'}},layers:[{id:'sat',type:'raster',source:'sat'}]};
var HYB={version:8,sources:{
  sat:{type:'raster',tiles:[ESRI+'World_Imagery/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:19,attribution:'Esri, Maxar, Earthstar Geographics'},
  roads:{type:'raster',tiles:[ESRI+'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:19},
  places:{type:'raster',tiles:[ESRI+'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:19}
},layers:[{id:'sat',type:'raster',source:'sat'},{id:'roads',type:'raster',source:'roads'},{id:'places',type:'raster',source:'places'}]};

var look='street',map=null,ready=false,failed=false,latest=null;
var am=null,pin=null,jm=null,acc=null,fitted=false,lastFollow=null,anim=null,satWarned=false;
var EMPTY={type:'FeatureCollection',features:[]};

function hav(a,b){
  var R=6371000,r=Math.PI/180,dLat=(b[1]-a[1])*r,dLng=(b[0]-a[0])*r;
  var x=Math.sin(dLat/2)*Math.sin(dLat/2)+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin(dLng/2)*Math.sin(dLng/2);
  return 2*R*Math.asin(Math.sqrt(x));
}
function fail(){if(!failed){failed=true;post('vectorfail');}}

try{
  map=new maplibregl.Map({container:'map',style:STYLES.street,center:[3.3792,6.5244],zoom:12,minZoom:4,maxZoom:19,attributionControl:{compact:true}});
}catch(e){fail();}

function setPaint(id,prop,val){try{map.setPaintProperty(id,prop,val);}catch(e){}}
function has(id,w){return id.indexOf(w)>=0;}
// Recolors the Street look so it is clearly colored. If a layer name differs
// from what is expected, that layer is simply left as it was.
function enhance(){
  if(look!=='street'){return;}
  try{
    var layers=map.getStyle().layers||[];
    for(var i=0;i<layers.length;i++){
      var l=layers[i],id=l.id,sl=l['source-layer']||'',t=l.type;
      if(t==='background'){setPaint(id,'background-color','#f3efe6');}
      else if(sl==='water'&&t==='fill'){setPaint(id,'fill-color','#7cc4f5');}
      else if(sl==='waterway'&&t==='line'){setPaint(id,'line-color','#7cc4f5');}
      else if(sl==='park'&&t==='fill'){setPaint(id,'fill-color','#b9e3a3');}
      else if(sl==='landcover'&&t==='fill'&&(has(id,'grass')||has(id,'wood')||has(id,'forest'))){setPaint(id,'fill-color','#bfe5aa');}
      else if(sl==='building'&&t==='fill'){setPaint(id,'fill-color','#e5d2bd');setPaint(id,'fill-outline-color','#cdb79f');}
      else if(sl==='building'&&t==='fill-extrusion'){setPaint(id,'fill-extrusion-color','#dfcab3');}
      else if(sl==='transportation'&&t==='line'){
        if(has(id,'rail')||has(id,'path')||has(id,'pedestrian')||has(id,'steps')||has(id,'ferry')){continue;}
        var casing=has(id,'casing');
        var major=has(id,'motorway')||has(id,'trunk')||has(id,'primary');
        var mid=has(id,'secondary')||has(id,'tertiary');
        var col;
        if(casing){col=major?'#e08a1e':mid?'#d9b24a':'#cfc6b8';}
        else{col=major?'#ffb347':mid?'#ffe08a':'#ffffff';}
        setPaint(id,'line-color',col);
      }
    }
  }catch(e){}
}
function ensureAcc(){
  try{
    if(!map.getSource('acc')){
      map.addSource('acc',{type:'geojson',data:EMPTY});
      map.addLayer({id:'acc-fill',type:'fill',source:'acc',paint:{'fill-color':['get','c'],'fill-opacity':0.12}});
      map.addLayer({id:'acc-line',type:'line',source:'acc',paint:{'line-color':['get','c'],'line-width':1}});
    }
  }catch(e){}
}
function circleGeo(lng,lat,r,c){
  var pts=[],n=64,k=Math.cos(lat*Math.PI/180);
  for(var i=0;i<=n;i++){
    var t=i/n*2*Math.PI;
    pts.push([lng+(r*Math.cos(t))/(111320*k),lat+(r*Math.sin(t))/111320]);
  }
  return {type:'FeatureCollection',features:[{type:'Feature',properties:{c:c},geometry:{type:'Polygon',coordinates:[pts]}}]};
}
function drawAcc(){
  if(!map||!ready)return;
  ensureAcc();
  var s=map.getSource('acc');
  if(s){s.setData(acc?circleGeo(acc.lng,acc.lat,acc.r,acc.c):EMPTY);}
}

function makePin(photo){
  var wrap=document.createElement('div');wrap.className='pin';
  var ring=document.createElement('div');ring.className='ring';
  var g=document.createElement('div');g.className='glyph';g.textContent='👤';ring.appendChild(g);
  if(photo&&/^https?:/.test(photo)){
    var img=document.createElement('img');
    img.onerror=function(){img.remove();};
    img.src=photo;ring.appendChild(img);
  }
  var tip=document.createElement('div');tip.className='tip';
  wrap.appendChild(ring);wrap.appendChild(tip);
  return {wrap:wrap,ring:ring,tip:tip};
}

// Glide between two REAL fixes. The final position is always the exact reported one.
function moveTo(to){
  if(anim){cancelAnimationFrame(anim);anim=null;}
  var ll=am.getLngLat(),from=[ll.lng,ll.lat],d=hav(from,to);
  if(d<1){return;}
  if(d>1000){am.setLngLat(to);return;}
  var t0=null,dur=900;
  function step(ts){
    if(t0===null){t0=ts;}
    var k=Math.min(1,(ts-t0)/dur);
    am.setLngLat([from[0]+(to[0]-from[0])*k,from[1]+(to[1]-from[1])*k]);
    if(k<1){anim=requestAnimationFrame(step);}else{anim=null;}
  }
  anim=requestAnimationFrame(step);
}

function apply(p){
  var a=null;
  if(p.artisan){
    a=[p.artisan.lng,p.artisan.lat];
    var fresh=!!p.artisan.fresh;
    if(!am){
      pin=makePin(p.artisan.photo);
      am=new maplibregl.Marker({element:pin.wrap,anchor:'bottom'}).setLngLat(a).addTo(map);
    } else {moveTo(a);}
    pin.ring.classList.toggle('old',!fresh);
    pin.tip.classList.toggle('old',!fresh);
    acc=(p.artisan.accuracy&&p.artisan.accuracy<=150)?{lng:a[0],lat:a[1],r:p.artisan.accuracy,c:fresh?'#f97316':'#888888'}:null;
  } else {
    if(anim){cancelAnimationFrame(anim);anim=null;}
    if(am){am.remove();am=null;pin=null;}
    acc=null;
  }
  drawAcc();
  if(p.job){
    var j=[p.job.lng,p.job.lat];
    if(!jm){var d=document.createElement('div');d.className='job';jm=new maplibregl.Marker({element:d}).setLngLat(j).addTo(map);}
    else{jm.setLngLat(j);}
  }
  if(!fitted){
    var pts=[];if(a)pts.push(a);
    if(jm){var jl=jm.getLngLat();pts.push([jl.lng,jl.lat]);}
    if(pts.length===1){map.jumpTo({center:pts[0],zoom:15});}
    else if(pts.length>1){
      var b=new maplibregl.LngLatBounds(pts[0],pts[0]);
      for(var i=1;i<pts.length;i++){b.extend(pts[i]);}
      map.fitBounds(b,{padding:60,maxZoom:16,duration:0});
    }
    if(pts.length){fitted=true;if(a){lastFollow=a;}}
  } else if(a&&p.recenter){
    map.easeTo({center:a,zoom:Math.max(map.getZoom(),15),duration:600});
    lastFollow=a;
  } else if(a&&p.follow){
    // Follow only real movement (~20 m), not GPS jitter.
    if(!lastFollow||hav(lastFollow,a)>20){map.easeTo({center:a,duration:1000});lastFollow=a;}
  }
}

window.updateMap=function(p){latest=p;if(ready){apply(p);}};

window.setLook=function(n){
  if(!map||!ready)return;
  look=n;
  var st=n==='satellite'?SAT:n==='hybrid'?HYB:(STYLES[n]||STYLES.street);
  try{map.setStyle(st);}catch(e){}
};

if(map){
  map.addControl(new maplibregl.NavigationControl({showCompass:false}),'top-left');
  var boot=setTimeout(function(){if(!ready){fail();}},25000);
  function becomeReady(){
    if(ready)return;
    ready=true;clearTimeout(boot);
    post('ready');
    ensureAcc();
    if(latest){apply(latest);}
  }
  map.on('load',function(){
    ready=true;clearTimeout(boot);
    post('ready');
    ensureAcc();
    if(latest){apply(latest);}
  });
  map.on('style.load',function(){becomeReady();enhance();drawAcc();});
  map.on('dragstart',function(e){if(e&&e.originalEvent){post('userpan');}});
  map.on('error',function(e){
    if(!ready){return;}
    if((look==='satellite'||look==='hybrid')&&e&&e.sourceId==='sat'&&!satWarned){
      satWarned=true;post('satfail');
    }
  });
}
</script></body></html>`;

// ─── Map provider layer B: the previous Leaflet map, kept as the safe fallback ─
const MAP_HTML_RASTER = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>
*{box-sizing:border-box}
html,body,#map{height:100%;margin:0;background:#111}
.pin{position:relative;width:52px;height:62px}
.ring{position:absolute;left:2px;top:0;width:48px;height:48px;border-radius:50%;border:3px solid #f97316;background:#2a2a2a;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.55)}
.ring.old{border-color:#888;filter:grayscale(1)}
.ring img{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}
.glyph{position:absolute;left:0;top:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:24px}
.tip{position:absolute;left:18px;top:46px;width:0;height:0;border-left:8px solid transparent;border-right:8px solid transparent;border-top:12px solid #f97316}
.tip.old{border-top-color:#888}
</style></head>
<body><div id="map"></div><script>
var map=L.map('map',{maxZoom:19,minZoom:4}).setView([6.5244,3.3792],12);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(map);
var am=null,pin=null,jm=null,ac=null,fitted=false,lastFollow=null,anim=null;
function post(m){if(window.ReactNativeWebView){window.ReactNativeWebView.postMessage(m);}}
map.on('dragstart',function(){post('userpan');});

function makePin(photo){
  var wrap=document.createElement('div');wrap.className='pin';
  var ring=document.createElement('div');ring.className='ring';
  var g=document.createElement('div');g.className='glyph';g.textContent='👤';ring.appendChild(g);
  if(photo&&/^https?:/.test(photo)){
    var img=document.createElement('img');
    img.onerror=function(){img.remove();};
    img.src=photo;ring.appendChild(img);
  }
  var tip=document.createElement('div');tip.className='tip';
  wrap.appendChild(ring);wrap.appendChild(tip);
  return {wrap:wrap,ring:ring,tip:tip};
}

function moveTo(to){
  if(anim){cancelAnimationFrame(anim);anim=null;}
  var from=am.getLatLng(),d=map.distance(from,to);
  if(d<1){return;}
  if(d>1000){am.setLatLng(to);if(ac){ac.setLatLng(to);}return;}
  var t0=null,dur=900;
  function step(ts){
    if(t0===null){t0=ts;}
    var k=Math.min(1,(ts-t0)/dur);
    var ll=L.latLng(from.lat+(to.lat-from.lat)*k,from.lng+(to.lng-from.lng)*k);
    am.setLatLng(ll);if(ac){ac.setLatLng(ll);}
    if(k<1){anim=requestAnimationFrame(step);}else{anim=null;}
  }
  anim=requestAnimationFrame(step);
}

window.updateMap=function(p){
  var a=null;
  if(p.artisan){
    a=L.latLng(p.artisan.lat,p.artisan.lng);
    var fresh=p.artisan.fresh,col=fresh?'#f97316':'#888888';
    if(!am){
      pin=makePin(p.artisan.photo);
      am=L.marker(a,{icon:L.divIcon({className:'',html:pin.wrap,iconSize:[52,62],iconAnchor:[26,58]}),zIndexOffset:1000,keyboard:false}).addTo(map);
    } else {moveTo(a);}
    pin.ring.classList.toggle('old',!fresh);
    pin.tip.classList.toggle('old',!fresh);
    if(p.artisan.accuracy&&p.artisan.accuracy<=150){
      if(!ac){ac=L.circle(a,{radius:p.artisan.accuracy,color:col,weight:1,fillOpacity:0.1}).addTo(map);}
      else{ac.setRadius(p.artisan.accuracy);ac.setStyle({color:col});}
    } else if(ac){map.removeLayer(ac);ac=null;}
  } else {
    if(anim){cancelAnimationFrame(anim);anim=null;}
    if(am){map.removeLayer(am);am=null;pin=null;}
    if(ac){map.removeLayer(ac);ac=null;}
  }
  if(p.job){
    var j=[p.job.lat,p.job.lng];
    if(!jm){jm=L.circleMarker(j,{radius:9,color:'#fff',weight:3,fillColor:'#22c55e',fillOpacity:1}).addTo(map);}
    else{jm.setLatLng(j);}
  }
  if(!fitted){
    var pts=[];if(a)pts.push(a);if(jm)pts.push(jm.getLatLng());
    if(pts.length===1){map.setView(pts[0],15);}
    else if(pts.length>1){map.fitBounds(L.latLngBounds(pts),{padding:[60,60],maxZoom:16});}
    if(pts.length){fitted=true;if(a){lastFollow=a;}}
  } else if(a&&p.recenter){
    map.setView(a,Math.max(map.getZoom(),15),{animate:true});
    lastFollow=a;
  } else if(a&&p.follow){
    if(!lastFollow||map.distance(lastFollow,a)>20){map.panTo(a,{animate:true,duration:1});lastFollow=a;}
  }
};
</script></body></html>`;

// Created once so the WebView is never reloaded by a re-render.
const SOURCE_VECTOR = { html: MAP_HTML_VECTOR, baseUrl: "https://zuno.ng" };
const SOURCE_RASTER = { html: MAP_HTML_RASTER, baseUrl: "https://zuno.ng" };

export default function TrackScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { job_id } = useLocalSearchParams<{ job_id?: string }>();

  const [token, setToken] = useState<string | null>(null);
  const [data, setData] = useState<any | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [connError, setConnError] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [following, setFollowing] = useState(true);
  const [engine, setEngine] = useState<"vector" | "raster">("vector");
  const [look, setLook] = useState<Look>("street");
  const [layersOpen, setLayersOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [, setTick] = useState(0);

  const webRef = useRef<WebView>(null);
  const mapReady = useRef(false);
  const followRef = useRef(true);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);

  const showNotice = (t: string) => {
    setNotice(t);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 4000);
  };

  // Load the customer's own session token.
  useEffect(() => {
    AsyncStorage.getItem(SESSION_KEY).then(v => {
      try { setToken(v ? JSON.parse(v).token : null); } catch { setToken(null); }
      if (!v) setLoading(false);
    }).catch(() => setLoading(false));
  }, []);

  const load = useCallback(async () => {
    if (!token || !job_id) return;
    try {
      const res = await fetch(`${API}/guest/jobs/${job_id}/track`, { headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 404) { setNotFound(true); setLoading(false); return; }
      const j = await res.json();
      if (!j.success) { setConnError(true); setLoading(false); return; }
      setData(j);
      setFetchedAt(Date.now());
      setConnError(false);
    } catch {
      setConnError(true);
    }
    setLoading(false);
  }, [token, job_id]);

  const ended = !!data && data.tracking === false;

  // Poll only while tracking is active. The timer is removed when the screen closes or tracking ends.
  useEffect(() => {
    if (!token || !job_id || ended || notFound) return;
    load();
    const iv = setInterval(load, POLL_MS);
    return () => clearInterval(iv);
  }, [token, job_id, ended, notFound, load]);

  // Keeps the freshness label moving between fetches.
  useEffect(() => {
    const iv = setInterval(() => setTick(t => t + 1), 2000);
    return () => clearInterval(iv);
  }, []);

  const artisan = data?.artisan;
  const job = data?.job;
  const hasArtisanLoc = !!artisan && validCoord(artisan.lat, artisan.lng) && artisan.age_seconds !== null;
  const hasJobLoc = !!job && validCoord(job.lat, job.lng);

  // Age = what the server said + time since we received it.
  const ageSec = hasArtisanLoc ? artisan.age_seconds + (Date.now() - fetchedAt) / 1000 : null;
  const lastUpdateMs = hasArtisanLoc ? fetchedAt - artisan.age_seconds * 1000 : null;

  type Key = "live" | "updating" | "delayed" | "stale" | "unavailable" | "lost";
  let statusKey: Key = "unavailable";
  if (connError) statusKey = "lost";
  else if (ageSec !== null) {
    statusKey = ageSec <= LIVE_MAX_AGE ? "live" : ageSec <= UPDATING_MAX_AGE ? "updating" : ageSec <= DELAYED_MAX_AGE ? "delayed" : "stale";
  }

  const statusMeta = {
    live:        { color: C.green, text: "Live location" },
    updating:    { color: C.amber, text: "Updating location..." },
    delayed:     { color: "#fb923c", text: "Location update delayed" },
    stale:       { color: C.red, text: "Location may be outdated" },
    unavailable: { color: C.red, text: "Location unavailable" },
    lost:        { color: C.red, text: "Connection interrupted" },
  }[statusKey];

  // The marker is orange only while the position is fresh; otherwise it is greyed.
  const markerFresh = statusKey === "live" || statusKey === "updating";

  const km = hasArtisanLoc && hasJobLoc ? distanceKm(artisan.lat, artisan.lng, job.lat, job.lng) : null;
  const img = photoUrl(artisan?.photo);

  const distanceText =
    km === null ? "Distance unavailable"
    : km < 0.1 ? "Less than 100 m away"
    : `About ${km.toFixed(1)} km away (straight line)`;

  const pushToMap = useCallback((recenter = false) => {
    if (!mapReady.current || !webRef.current) return;
    const payload = {
      artisan: hasArtisanLoc ? { lat: artisan.lat, lng: artisan.lng, accuracy: artisan.accuracy, fresh: markerFresh, photo: img } : null,
      job: hasJobLoc ? { lat: job.lat, lng: job.lng } : null,
      recenter,
      follow: followRef.current,
    };
    webRef.current.injectJavaScript(`window.updateMap(${JSON.stringify(payload)});true;`);
  }, [hasArtisanLoc, hasJobLoc, artisan?.lat, artisan?.lng, artisan?.accuracy, job?.lat, job?.lng, markerFresh, img]);

  useEffect(() => { pushToMap(false); }, [pushToMap]);

  const resumeFollow = () => {
    followRef.current = true;
    setFollowing(true);
    pushToMap(true);
  };

  const chooseLook = (k: Look) => {
    setLook(k);
    setLayersOpen(false);
    webRef.current?.injectJavaScript(`window.setLook(${JSON.stringify(k)});true;`);
  };

  const onWebMessage = (e: any) => {
    const m = e?.nativeEvent?.data;
    if (m === "userpan") {
      if (followRef.current) { followRef.current = false; setFollowing(false); }
    } else if (m === "ready") {
      // Re-apply the customer's chosen look if the map was reloaded.
      if (look !== "street") {
        webRef.current?.injectJavaScript(`window.setLook(${JSON.stringify(look)});true;`);
      }
    } else if (m === "vectorfail") {
      if (engine === "vector") {
        mapReady.current = false;
        setLayersOpen(false);
        setEngine("raster");
      }
    } else if (m === "satfail") {
      setLook("street");
      webRef.current?.injectJavaScript(`window.setLook("street");true;`);
      showNotice("Satellite view is unavailable right now.");
    }
  };

  const stage = data?.stage || "accepted";
  const stageColor = STAGE_COLOR[stage] || C.orange;

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />

      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="arrow-back" size={22} color={C.text} />
        </TouchableOpacity>
        <Text style={s.title}>Track Your Artisan</Text>
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={C.orange} size="large" /></View>
      ) : notFound || !token ? (
        <View style={s.center}>
          <Ionicons name="lock-closed-outline" size={40} color={C.grey2} />
          <Text style={s.endTitle}>Tracking not available</Text>
          <Text style={s.endSub}>This job can't be tracked from this account.</Text>
        </View>
      ) : ended ? (
        <View style={s.center}>
          <Ionicons name="checkmark-circle" size={56} color={C.green} />
          <Text style={s.endTitle}>{data.status === "cancelled" ? "Job cancelled" : "Job finished"}</Text>
          <Text style={s.endSub}>Live tracking has ended.</Text>
          <TouchableOpacity style={s.primaryBtn} onPress={() => router.back()}>
            <Text style={s.primaryTxt}>Back to home</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={{ flex: 1 }}>
            <WebView
              key={engine}
              ref={webRef}
              originWhitelist={["*"]}
              source={engine === "vector" ? SOURCE_VECTOR : SOURCE_RASTER}
              javaScriptEnabled
              domStorageEnabled
              onMessage={onWebMessage}
              onLoadEnd={() => { mapReady.current = true; pushToMap(true); }}
              style={{ backgroundColor: "#111" }}
            />

            {hasArtisanLoc && (
              <TouchableOpacity style={s.recenter} onPress={resumeFollow}>
                <Ionicons name="locate" size={20} color={C.text} />
              </TouchableOpacity>
            )}

            {engine === "vector" && (
              <TouchableOpacity style={s.layersBtn} onPress={() => setLayersOpen(v => !v)}>
                <Ionicons name="layers" size={20} color={C.text} />
              </TouchableOpacity>
            )}

            {layersOpen && engine === "vector" && (
              <View style={s.layersPanel}>
                <Text style={s.layersTitle}>Map layers</Text>
                {LOOKS.map(o => (
                  <TouchableOpacity key={o.key} style={s.layerRow} onPress={() => chooseLook(o.key)}>
                    <Ionicons name={o.icon} size={18} color={look === o.key ? C.orange : C.grey1} />
                    <Text style={[s.layerTxt, look === o.key && { color: C.orange }]}>{o.label}</Text>
                    <Ionicons
                      name={look === o.key ? "radio-button-on" : "radio-button-off"}
                      size={18}
                      color={look === o.key ? C.orange : C.grey2}
                    />
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {!!notice && (
              <View style={s.notice}><Text style={s.noticeTxt}>{notice}</Text></View>
            )}

            {hasArtisanLoc && (
              following ? (
                <View style={s.followChip}>
                  <Ionicons name="navigate" size={14} color="#60a5fa" />
                  <Text style={s.followTxt}>  Following</Text>
                </View>
              ) : (
                <TouchableOpacity style={[s.followChip, { backgroundColor: C.orange }]} onPress={resumeFollow}>
                  <Ionicons name="navigate" size={14} color="#fff" />
                  <Text style={s.followTxt}>  Resume following</Text>
                </TouchableOpacity>
              )
            )}
          </View>

          <View style={[s.sheet, { paddingBottom: insets.bottom + 14 }]}>
            <View style={s.row}>
              {img ? (
                <Image source={{ uri: img }} style={s.avatar} />
              ) : (
                <View style={[s.avatar, { backgroundColor: C.orange, alignItems: "center", justifyContent: "center" }]}>
                  <Ionicons name="person" size={22} color="#fff" />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={s.name} numberOfLines={1}>{artisan?.name || "Artisan"}</Text>
                {artisan?.rating ? <Text style={s.sub}>⭐ {Number(artisan.rating).toFixed(1)}</Text> : null}
              </View>
              <View style={[s.stagePill, { backgroundColor: stageColor + "26" }]}>
                <Text style={[s.stageTxt, { color: stageColor }]}>{STAGE_TEXT[stage] || "Accepted"}</Text>
              </View>
            </View>

            <View style={s.statusRow}>
              <View style={[s.dot, { backgroundColor: statusMeta.color }]} />
              <Text style={[s.statusTxt, { color: statusMeta.color }]}>{statusMeta.text}</Text>
            </View>
            {lastUpdateMs !== null && (
              <Text style={s.sub}>
                Last update {clockText(lastUpdateMs)}
                {ageSec !== null ? `  ·  ${ageText(ageSec)}` : ""}
              </Text>
            )}
            {connError && lastUpdateMs !== null && (
              <Text style={[s.sub, { marginTop: 2 }]}>Showing the last known position until the connection returns.</Text>
            )}

            <Text style={[s.sub, { marginTop: 6 }]}>
              {distanceText}
              {"   ·   "}ETA unavailable
            </Text>
            {hasArtisanLoc && artisan.accuracy !== null && artisan.accuracy > 100 && (
              <Text style={[s.sub, { marginTop: 4 }]}>Location accuracy is low.</Text>
            )}

            <TouchableOpacity style={s.primaryBtn} onPress={() => router.push("/chat?role=guest" as any)}>
              <Ionicons name="chatbubble-ellipses" size={18} color="#fff" />
              <Text style={s.primaryTxt}>  Chat with artisan</Text>
            </TouchableOpacity>
          </View>
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 10, backgroundColor: C.bg },
  backBtn: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.surface, alignItems: "center", justifyContent: "center", marginRight: 12 },
  title: { color: C.text, fontSize: 18, fontWeight: "900" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 32, gap: 8 },
  endTitle: { color: C.text, fontSize: 20, fontWeight: "900", marginTop: 8 },
  endSub: { color: C.grey2, fontSize: 14, textAlign: "center" },
  recenter: { position: "absolute", right: 14, top: 14, width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center" },
  layersBtn: { position: "absolute", right: 14, top: 66, width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center" },
  layersPanel: { position: "absolute", right: 64, top: 66, width: 168, backgroundColor: "rgba(17,17,17,0.96)", borderRadius: 16, borderWidth: 1, borderColor: C.border, paddingVertical: 8, paddingHorizontal: 12 },
  layersTitle: { color: C.grey2, fontSize: 11.5, fontWeight: "800", marginBottom: 4, letterSpacing: 0.4 },
  layerRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9 },
  layerTxt: { flex: 1, color: C.text, fontSize: 14, fontWeight: "700" },
  notice: { position: "absolute", top: 14, alignSelf: "center", left: 70, right: 70, backgroundColor: "rgba(0,0,0,0.78)", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  noticeTxt: { color: "#fff", fontSize: 12.5, fontWeight: "700", textAlign: "center" },
  followChip: { position: "absolute", left: 14, bottom: 14, flexDirection: "row", alignItems: "center", backgroundColor: "rgba(0,0,0,0.7)", borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8 },
  followTxt: { color: "#fff", fontSize: 12.5, fontWeight: "800" },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, borderTopWidth: 1, borderColor: C.border },
  row: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 },
  avatar: { width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: C.orange },
  name: { color: C.text, fontSize: 17, fontWeight: "900" },
  sub: { color: C.grey2, fontSize: 12.5 },
  stagePill: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  stageTxt: { fontWeight: "800", fontSize: 12 },
  statusRow: { flexDirection: "row", alignItems: "center", marginBottom: 4 },
  dot: { width: 9, height: 9, borderRadius: 5, marginRight: 7 },
  statusTxt: { fontSize: 14, fontWeight: "800" },
  primaryBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: C.orange, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 24, marginTop: 14 },
  primaryTxt: { color: "#fff", fontWeight: "900", fontSize: 15 },
});