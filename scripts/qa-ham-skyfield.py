"""Independent Skyfield/SGP4 verification of the public-data staging plan.

Run using an isolated Python environment with skyfield installed, passing the
ham-qa-plan.json emitted by qa-ham-passes.mjs. No external network is used here.
"""
import json
import sys
from datetime import datetime, timezone
from sgp4.api import Satrec
from sgp4.omm import initialize
from skyfield.api import EarthSatellite, load, wgs84

with open(sys.argv[1], encoding="utf8") as handle:
    data = json.load(handle)
ts = load.timescale(builtin=True)
station = data["plan"]["observer"]
observer = wgs84.latlon(station["latitude"], station["longitude"], elevation_m=station["heightM"])
orbits = {s["noradId"]: s["orbit"] for s in data["catalog"]["satellites"]}
errors = []
for p in data["plan"]["passes"]:
    omm = orbits[p["noradId"]]
    if "line1" in omm:
        satellite = EarthSatellite(omm["line1"], omm["line2"], p["name"], ts)
    else:
        model = Satrec()
        initialize(model, omm)
        satellite = EarthSatellite.from_satrec(model, ts)
    difference = satellite - observer
    for key in ["aos", "peak", "los", "usefulStart", "usefulEnd"]:
        point = p[key]
        t = ts.from_datetime(datetime.fromtimestamp(point["at"] / 1000, timezone.utc))
        alt, az, distance = difference.at(t).altaz()
        az_error = abs((az.degrees - point["azimuth"] + 180) % 360 - 180)
        el_error = abs(alt.degrees - point["elevation"])
        range_error = abs(distance.km - point["rangeKm"])
        errors.append((az_error, el_error, range_error))
        assert az_error < 0.08, (p["name"], key, az_error)
        assert el_error < 0.08, (p["name"], key, el_error)
        assert range_error < 1.0, (p["name"], key, range_error)
    begin = ts.from_datetime(datetime.fromtimestamp((p["aos"]["at"] - 60_000) / 1000, timezone.utc))
    end = ts.from_datetime(datetime.fromtimestamp((p["los"]["at"] + 60_000) / 1000, timezone.utc))
    times, events = satellite.find_events(observer, begin, end, altitude_degrees=0.0)
    found = {int(event): time.utc_datetime().timestamp() * 1000 for time, event in zip(times, events)}
    assert abs(found[0] - p["aos"]["at"]) < 2_000
    assert abs(found[2] - p["los"]["at"]) < 2_000
print(json.dumps({"ok": True, "independentLibrary": "Skyfield + python-sgp4", "passes": len(data["plan"]["passes"]),
                  "maxAzErrorDeg": max(e[0] for e in errors), "maxElErrorDeg": max(e[1] for e in errors),
                  "maxRangeErrorKm": max(e[2] for e in errors), "aosLosToleranceSeconds": 2}, indent=2))
