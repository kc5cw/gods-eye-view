# PSK Reporter view

The Ham Radio edition can map recent PSK Reporter reception endpoints and the
reported signal paths between transmitters and receivers. Open it from the
first-launch **PSK REPORTER** card or later from **Ham Radio → PSK Reporter**.

## Callsign search

Choose **Callsign** and submit an amateur-radio callsign. The official retrieval
API returns recent reception reports pertinent to that callsign. Endpoints with
valid Maidenhead locators are mapped; reports without usable location remain in
the report count but cannot be placed on the globe.

## QTH or grid search

Choose **QTH or grid**. A 4- or 6-character Maidenhead locator is accepted
directly. A place name is resolved through Photon/OpenStreetMap to a
representative point, converted to Maidenhead, and queried as its 4-character
field. This is intentionally area-level—not street-level station accuracy.

## Freshness, limits and privacy

- The view requests up to the last six hours and displays at most 500 returned
  reports, 250 distinct mapped endpoints and 300 paths.
- Repeated identical queries are cached for five minutes, matching PSK
  Reporter's published guidance. A last-good result may be shown for up to 30
  minutes if a refresh fails, with a stale warning.
- Callsign/grid queries are sent to PSK Reporter only when submitted. A
  place-name QTH is also sent to Photon/OpenStreetMap for geocoding.
- A spot is a contributed observation, not proof of identity, exact location,
  contact completion, propagation guarantee or permission to transmit.

Official sources: [PSK Reporter](https://pskreporter.info/) and its
[developer/retrieval documentation](https://pskreporter.info/pskdev.html).
