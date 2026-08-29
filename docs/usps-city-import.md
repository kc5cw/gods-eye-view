# Optional private USPS city aliases

The public app includes every U.S. Census 2025 place with a representative coordinate and Census Vintage 2025 population-based display rank. This covers Castle Rock and other incorporated places/CDPs without an API key.

USPS City State Product data is different: it represents mailing-name and ZIP relationships, is encrypted, licensed, updated monthly, and may not be exported or redistributed. The repository therefore does **not** contain USPS records. If you are a license holder, keep the product and every derived file private.

## Stage a licensed export

Create a normalized CSV with these columns:

```csv
city,state,zip,preferred_city,latitude,longitude
```

Only `city` and `state` are required. `preferred_city` helps match an alternate mailing name to the bundled Census coordinate. Latitude/longitude are optional and override that match. Then run:

```sh
node scripts/import-usps-city-state.mjs /private/path/usps-cities.csv
```

The importer writes `.gev-data/usps-city-aliases.json` with mode `0600`; `.gev-data/` is ignored by Git. The public app does not serve this file. Connecting it requires an authenticated private-data channel so a network-accessible God's Eye instance cannot leak licensed records.

Do not commit, publish, or redistribute the input or generated private file unless your USPS license explicitly permits it. See the [USPS City State Product documentation](https://postalpro.usps.com/address-quality/city-state-product) for current ordering, licensing, and update terms.
