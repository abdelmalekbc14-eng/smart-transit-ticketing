# Smart Transit - QR Ticketing

Final project of the DevOps & Cloud Computing course (5th year Software Engineering).

A small ticketing system for public transport: a passenger books a trip, gets a ticket with a QR code,
and the ticket can be validated only once.

The application is kept simple on purpose. The main part of the project is the DevOps workflow:
a merge on `main` starts a Jenkins pipeline that tests the code, builds the Docker images, pushes them
to GitHub Container Registry and deploys the new version on Kubernetes (k3s).

## Web interface

The booking service also serves a web interface on `/`. Click a screenshot to enlarge it.

| 1. Book | 2. Gate | 3. Live board |
| --- | --- | --- |
| [![Issued ticket and QR code](docs/screenshots/web-booking.png)](docs/screenshots/web-booking.png) | [![Gate accepting a valid ticket](docs/screenshots/web-gate.png)](docs/screenshots/web-gate.png) | [![Scan results, recent tickets and acceptance rate](docs/screenshots/web-board.png)](docs/screenshots/web-board.png) |

The application runs on our laptop, there is no public server. To try it, start it with
[Docker Compose](#docker-compose) and open http://localhost:8000/ (http://localhost:30080/ on the Kubernetes cluster).

1. **Book**: enter a passenger name, two different cities and a date, then click **Issue my ticket**.
2. Click **Scan at the gate**. The browser reads the QR code of the ticket and the gate shows **ACCEPTED**.
3. In **Quick scan**, scan the same ticket again: **ALREADY USED**. **Fake QR code** gives **UNKNOWN**.
4. **Live board** shows the last scans and the totals for each result.

## Team and responsibilities

- BENAYAD CHERIF Abdelmalek - Jenkins pipeline (Jenkinsfile), Jenkins and k3d setup, GHCR registry, review and merge of the pull requests, web interface, README and report.
- MALKI Amine — I built the booking service to create, view, and mark tickets as used, added QR code generation, wrote the service tests, created the Postman collection, and demonstrated and fixed a pipeline failure.
- HAFID Mohamed Houssem - Docker and Docker Compose, Kubernetes manifests, and Prometheus/Grafana monitoring.
- KEDAM Houssam — I built the validation service to check QR tickets, store validations, and report acceptance statistics, added database backup and restore scripts, and wrote its tests.

## Features

- Book a trip: the booking service creates a ticket (price, status `valid`, QR content `TICKET:<uuid>`).
- Get the QR code of a ticket as a PNG image.
- Validate a scanned QR code: the validation service calls the booking service to use the ticket.
  The result is `accepted` the first time, then `already_used`. A QR code that does not match a ticket gives `unknown`.
- History of the validations and statistics (`/stats`, with the acceptance rate).
- `/health` on both services returns the deployed version (the commit id).
- `/metrics` on the validation service for Prometheus.
- Web interface served by the booking service on `/`: book a ticket, scan it at the gate
  (camera, QR image or code) and follow the scans on a live board.

| Service | Port | Endpoints |
|---|---|---|
| booking-service | 8000 (NodePort 30080 on Kubernetes) | `GET /` (web interface), `POST /bookings`, `GET /bookings`, `GET /bookings/{ticket_id}`, `GET /bookings/{ticket_id}/qr`, `POST /tickets/{ticket_id}/use`, `GET /health` |
| validation-service | 8001 (NodePort 30081 on Kubernetes) | `POST /validate`, `GET /validations`, `GET /stats`, `GET /metrics`, `GET /health` |

The application can be used with the web interface, Swagger (`/docs` on each service) or the Postman collection
`docs/postman/smart-transit.postman_collection.json`.

## Technologies

| Part | Tools |
|---|---|
| Services | Python 3.12, FastAPI, SQLAlchemy 2, psycopg 3, qrcode, httpx |
| Database | PostgreSQL 16 (official image `postgres:16-alpine`) |
| Tests | pytest, FastAPI TestClient, SQLite (temporary file), `httpx.MockTransport` to fake the booking service |
| Containers | Docker (multi-stage Dockerfiles), Docker Compose |
| CI/CD | Jenkins (in Docker, with its own Docker engine `docker:dind`), Jenkinsfile |
| Registry | GitHub Container Registry (GHCR) |
| Orchestration | k3s with k3d, kubectl |
| Monitoring | container logs, `kubectl`, Prometheus and Grafana (bonus) |

## Architecture

![Architecture](docs/architecture.svg)

- The client books a trip on the booking service and gets the QR code.
- To validate a ticket, the client sends the QR content to the validation service. The validation service
  calls `POST /tickets/{id}/use` on the booking service (`BOOKING_URL=http://booking-service:8000`).
  The name `booking-service` is resolved by the Docker network or by the Kubernetes Service.
- The ticket is marked as used in one SQL update, so the same ticket can't be accepted twice.
- The two services use the same PostgreSQL database but each one has its own table
  (`tickets` for booking, `validations` for validation). The validation service never reads the `tickets` table.
- The data is stored on a volume (`pgdata` with Compose, PersistentVolumeClaim `postgres-data` on Kubernetes).

```
services/booking/        booking service (app, tests, Dockerfile)
services/validation/     validation service (app, tests, Dockerfile)
docker-compose.yml       local deployment
.env.example             example of the variables used by Compose
Jenkinsfile              CI/CD pipeline
k8s/                     Kubernetes manifests (namespace transit)
k8s/monitoring/          Prometheus and Grafana (namespace monitoring)
infra/jenkins/           Jenkins in Docker
infra/k8s/               ServiceAccount used by Jenkins to deploy
db/                      backup and restore scripts for PostgreSQL
docs/                    architecture diagram, Postman collection, screenshots
```

## Git workflow

- `main`: deployed version. Every merge on `main` starts the pipeline.
- `dev`: integration branch.
- `feature/*`, `fix/*`, `docs/*`: one branch per task, merged in `dev` with a pull request.
- When `dev` is ready, a pull request `dev` -> `main` is merged.

Each member committed their own part from their own GitHub account. Pull requests:
https://github.com/abdelmalekbc14-eng/smart-transit-ticketing/pulls?q=is%3Apr

## Installation and execution

Requirements: Git and Docker Desktop. For Kubernetes: k3d and kubectl.

```
git clone https://github.com/abdelmalekbc14-eng/smart-transit-ticketing.git
cd smart-transit-ticketing
```

Run the tests without installing Python, with the `test` stage of the Dockerfiles:

```
docker build --target test -t booking-service-test services/booking
docker run --rm booking-service-test
docker build --target test -t validation-service-test services/validation
docker run --rm validation-service-test
```

Or with Python 3.12:

```
cd services/booking
python -m venv .venv
.venv/bin/pip install -r requirements-dev.txt     # on Windows: .venv\Scripts\pip
.venv/bin/pytest
```

## Docker Compose

Only Docker Desktop is needed (no Jenkins, no Kubernetes). From the root of the repository:

```
cp .env.example .env              # on Windows: copy .env.example .env
                                  # then change POSTGRES_PASSWORD (the file .env is not in Git)
docker compose up -d --build
docker compose ps
```

When PostgreSQL is healthy and the two services are running, open the web interface and follow the
[four steps above](#web-interface). `docker compose stop` pauses the demo and keeps the data.

- Web interface: http://localhost:8000/
- Booking service: http://localhost:8000/docs
- Validation service: http://localhost:8001/docs

Quick test:

```
curl -X POST http://localhost:8000/bookings -H "Content-Type: application/json" \
  -d '{"passenger_name":"Amine Malki","origin":"Oran","destination":"Alger","travel_date":"2026-12-20"}'
# copy the qr_data of the answer
curl -X POST http://localhost:8001/validate -H "Content-Type: application/json" -d '{"qr_data":"TICKET:<ticket_id>"}'
curl http://localhost:8001/stats
```

- `postgres` has a healthcheck, the booking service starts only when the database is ready.
- The services talk to each other on the network `transit-net` with the service names.
- `docker compose logs -f validation-service` shows the logs.
- `docker compose down` stops everything. The data stays in the volume `pgdata` (`down -v` deletes it).
- Backup and restore: `./db/backup.sh compose` and `./db/restore.sh compose backup_<date>.sql`.

## Jenkins pipeline

Jenkins runs in Docker on the same machine as the cluster (`infra/jenkins`). It has its own Docker
engine (`docker:dind`), the Docker CLI and kubectl, and it is connected to the Docker network of the k3d cluster.

```
cd infra/jenkins
docker compose -p transit-jenkins up -d --build
```

Jenkins is on http://localhost:8080. The job `smart-transit` is a Pipeline job: "Pipeline script from SCM",
Git, this repository, branch `*/main`, script path `Jenkinsfile`.
The job checks GitHub every 2 minutes (`pollSCM('H/2 * * * *')`): Jenkins runs on our laptop,
so GitHub can't call it with a webhook.

Credentials are stored in Jenkins, not in the code:

- `ghcr-creds`: GitHub username and a token with the `write:packages` scope.
- `kubeconfig`: kubeconfig of the ServiceAccount `jenkins-deployer` (`infra/k8s/jenkins-rbac.yaml`),
  which can only change the `transit` namespace.

| Stage | What it does |
|---|---|
| Checkout | Gets the code. `IMAGE_TAG` = short id of the commit. |
| Build | `docker build --target test` for each service: installs the dependencies and copies the tests. |
| Test | `docker run --rm <service>-test` runs pytest. If a test fails, the next stages are skipped. |
| Build Docker Images | `docker build --target runtime` with `APP_VERSION=<commit>`. |
| Tag Images | `ghcr.io/abdelmalekbc14-eng/<service>:<commit>` and `:build-<build number>`. |
| Push Images | `docker login ghcr.io` with `ghcr-creds`, then push of the two tags. |
| Deploy | Replaces `IMAGE_TAG` in `k8s/*.yaml`, `kubectl apply`, waits for `kubectl rollout status`, then checks that `/health` returns the new commit id. |

What we tested:

- Build #5: test changed on purpose (price 60 instead of 50). The Test stage failed, the next stages were
  skipped and Kubernetes kept the previous version `df064bf`.
- Build #6: test fixed. All stages passed and version `891652b` was deployed.
- Build #7: new field `acceptance_rate` in `/stats`. Version `36c6703` was deployed without any manual command.
- Build #10: after PR #21, all 18 tests passed and version `3bade6c` deployed the web interface.

## Docker images

The images are public on GHCR:

- https://github.com/users/abdelmalekbc14-eng/packages/container/package/booking-service
- https://github.com/users/abdelmalekbc14-eng/packages/container/package/validation-service

Each image has two tags: the commit id and the build number (`build-<n>`). We don't use `latest`.
The version shown in the report is `3bade6c` (`build-10`):

```
docker pull ghcr.io/abdelmalekbc14-eng/booking-service:3bade6c
docker pull ghcr.io/abdelmalekbc14-eng/validation-service:3bade6c
```

The runtime images are based on `python:3.12-slim` and run with a non-root user.

## Kubernetes

Cluster k3s with k3d, 1 server and 1 agent. The NodePorts are published on the laptop:

```
k3d cluster create transit --agents 1 --api-port 127.0.0.1:6550 -p "30080-30081:30080-30081@loadbalancer"
```

To do once (the password is never in Git):

```
kubectl apply -f k8s/00-namespace.yaml
kubectl -n transit create secret generic transit-db --from-literal=POSTGRES_USER=transit --from-literal=POSTGRES_PASSWORD=<password>
kubectl apply -f infra/k8s/jenkins-rbac.yaml
```

After that, Jenkins deploys the application. To deploy a version by hand:

```
TAG=3bade6c
for f in k8s/*.yaml; do sed "s/IMAGE_TAG/$TAG/g" "$f"; echo "---"; done | kubectl apply -f -
```

| File | Objects |
|---|---|
| `00-namespace.yaml` | Namespace `transit` |
| `configmap.yaml` | ConfigMap `transit-config` (`POSTGRES_DB`, `BOOKING_URL`) |
| `examples/secret.example.yaml` | Example of the Secret `transit-db` (the real one is created with kubectl) |
| `postgres.yaml` | PersistentVolumeClaim `postgres-data` (1Gi), Deployment `postgres` (strategy Recreate), Service ClusterIP `postgres:5432` |
| `booking.yaml` | Deployment + Service NodePort 30080, readiness and liveness probes on `/health`, requests and limits |
| `validation.yaml` | Deployment + Service NodePort 30081, same probes and limits |

- Web interface: http://localhost:30080/
- Booking service: http://localhost:30080/docs
- Validation service: http://localhost:30081/docs

Useful commands:

```
kubectl get pods,svc,pvc -n transit
kubectl -n transit scale deployment validation-service --replicas=2
kubectl -n transit delete pod <pod name>          # the Deployment creates a new pod
kubectl -n transit logs deploy/validation-service
./db/backup.sh k8s
```

`kubectl scale` doesn't change the YAML file, so the next pipeline puts `validation-service` back to 1 replica.
PostgreSQL stays at 1 replica because it is stateful and uses one volume.

### Monitoring (bonus)

Prometheus reads `/metrics` of the validation service every 15 seconds (counter `ticket_validations_total`
by result). It has two alert rules: `ValidationServiceDown` if the service can't be scraped for 1 minute,
and `TooManyRejectedTickets` if more than 5 tickets are rejected in 5 minutes.
Grafana uses Prometheus as data source and has the dashboard "Smart Transit Ticketing". Both are loaded
from ConfigMaps when Grafana starts.

```
kubectl apply -f k8s/monitoring/namespace.yaml
kubectl -n monitoring create secret generic grafana-admin --from-literal=admin-password=<password>
kubectl apply -f k8s/monitoring/
kubectl -n monitoring port-forward svc/prometheus 9090:9090
kubectl -n monitoring port-forward svc/grafana 3001:3000
```

Prometheus: http://localhost:9090, Grafana: http://localhost:3001 (user `admin`).

## Bonus features

- Monitoring with Prometheus and Grafana: metrics, two alert rules and a dashboard (see [Monitoring](#monitoring-bonus)).
- Advanced tests: in the validation tests the booking service is replaced by `httpx.MockTransport`. The error cases
  (booking service down, wrong QR format, ticket used twice), the Prometheus counter and CORS are tested.
  After each deployment, Jenkins checks that `/health` returns the new commit.
- Web interface that reads the QR code in the browser (camera, image or code).
- Postman collection, backup and restore scripts, and a Jenkins account limited to the `transit` namespace.

## Screenshots

| | |
|---|---|
| Pull requests | [github-pull-requests.png](docs/screenshots/github-pull-requests.png) |
| Docker Compose | [compose-up.png](docs/screenshots/compose-up.png), [compose-scenario.png](docs/screenshots/compose-scenario.png) |
| Jenkins | [jenkins-stage-view.png](docs/screenshots/jenkins-stage-view.png), [jenkins-failed-test.png](docs/screenshots/jenkins-failed-test.png), [jenkins-deploy.png](docs/screenshots/jenkins-deploy.png) |
| Registry | [ghcr-booking-service.png](docs/screenshots/ghcr-booking-service.png), [ghcr-validation-service.png](docs/screenshots/ghcr-validation-service.png) |
| Kubernetes | [k8s-pods-services.png](docs/screenshots/k8s-pods-services.png), [k8s-scaling.png](docs/screenshots/k8s-scaling.png), [k8s-pod-recovery.png](docs/screenshots/k8s-pod-recovery.png), [k8s-logs.png](docs/screenshots/k8s-logs.png) |
| Application | [web-booking.png](docs/screenshots/web-booking.png), [web-gate.png](docs/screenshots/web-gate.png), [web-board.png](docs/screenshots/web-board.png), [swagger-booking.png](docs/screenshots/swagger-booking.png), [k8s-scenario.png](docs/screenshots/k8s-scenario.png) |
| Monitoring | [grafana.png](docs/screenshots/grafana.png), [prometheus-alerts.png](docs/screenshots/prometheus-alerts.png) |

![Jenkins stage view](docs/screenshots/jenkins-stage-view.png)
