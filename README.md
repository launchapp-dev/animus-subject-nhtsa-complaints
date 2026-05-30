# animus-subject-nhtsa-complaints

NHTSA vehicle complaints subject backend plugin for Animus.

This plugin reads the public National Highway Traffic Safety Administration complaints API and exposes each vehicle complaint as a `nhtsa.complaint` subject. By default it lists complaints for 2020 Honda Accord vehicles so routine list and health checks stay small and deterministic.

## Install

```sh
animus plugin install launchapp-dev/animus-subject-nhtsa-complaints
```

## Use

```sh
animus subject list --kind nhtsa.complaint --limit 5 --json
```

```sh
animus subject get --kind nhtsa.complaint --id nhtsa.complaint:11739213 --json
```

## Configuration

- `NHTSA_COMPLAINTS_API_URL`: optional NHTSA API base URL. Defaults to `https://api.nhtsa.gov`.
- `NHTSA_COMPLAINTS_MAKE`: optional vehicle make. Defaults to `Honda`.
- `NHTSA_COMPLAINTS_MODEL`: optional vehicle model. Defaults to `Accord`.
- `NHTSA_COMPLAINTS_MODEL_YEAR`: optional vehicle model year. Defaults to `2020`.
- `NHTSA_COMPLAINTS_ODI_NUMBER`: optional ODI complaint number filter. When set, list uses the ODI lookup endpoint.
- `NHTSA_COMPLAINTS_LOCAL_QUERY`: optional local text query applied to complaint rows after fetch.
- `NHTSA_COMPLAINTS_LIMIT`: optional maximum complaint row count from 1 to 100. Defaults to 20.

## Source

- NHTSA Datasets and APIs: https://www.nhtsa.gov/nhtsa-datasets-and-apis
- NHTSA API use policy: https://api.nhtsa.gov/
- Vehicle complaints endpoint: https://api.nhtsa.gov/complaints/complaintsByVehicle?make=Honda&model=Accord&modelYear=2020
- ODI lookup endpoint: https://api.nhtsa.gov/complaints/odinumber?odinumber=11739213
