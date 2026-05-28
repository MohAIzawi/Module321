# Module 321 - Application microservices

## Fonctionnalites

Cette application permet de creer et traiter des taches de maniere asynchrone.
Elle est composee de deux microservices REST, d'une API Gateway Traefik, d'un
broker RabbitMQ et d'une base SQL PostgreSQL.

### Microservices

#### service-node

- Technologie: Node.js + Express
- Role: gestion des taches
- Base SQL: PostgreSQL, table `tasks`
- API REST:
  - `POST /node/tasks`: cree une tache
  - `GET /node/tasks`: liste les taches
  - `PATCH /node/tasks/{taskId}/status`: met a jour le statut d'une tache
- RabbitMQ: publie un message dans la queue `task.created` apres creation
- Swagger UI: `/node/api-docs`

#### service-python

- Technologie: Python + FastAPI
- Role: traitement asynchrone des taches
- Base SQL: PostgreSQL, table `processed_tasks`
- API REST:
  - `GET /python/processed-tasks`: liste les taches traitees
  - `GET /python/health`: verifie l'etat du service
- RabbitMQ: consomme les messages de la queue `task.created`
- Swagger UI: `/python/docs`

## Architecture

Technologies utilisees:

- Node.js / Express
- Python / FastAPI
- PostgreSQL
- RabbitMQ
- Traefik
- Docker Compose
- Docker Swarm

Flux principal:

1. Le client envoie `POST /node/tasks` via Traefik.
2. Traefik route la requete vers `service-node`.
3. `service-node` enregistre la tache en PostgreSQL avec le statut `pending`.
4. `service-node` publie un message RabbitMQ dans la queue `task.created`.
5. `service-python` consomme le message.
6. `service-python` simule un traitement, enregistre la tache traitee, puis appelle
   `PATCH /node/tasks/{taskId}/status` pour passer la tache a `done`.

Traefik centralise l'acces aux APIs avec deux prefixes:

- `/node` pour le service Node.js
- `/python` pour le service Python

## RabbitMQ

Pattern choisi: **Work Queues**.

Fonctionnement:

- `service-node` est le producteur.
- `service-python` est le consommateur.
- Les messages sont envoyes dans la queue durable `task.created`.
- Les consumers utilisent `prefetch_count=1`, ce qui repartit les taches entre
  les replicas Python sans donner trop de travail a un seul worker.

Valeur ajoutee:

- Le service principal repond rapidement au client.
- Le traitement est decouple de la creation de tache.
- Si un worker Python est indisponible, les messages restent dans RabbitMQ.
- En Docker Swarm, plusieurs replicas Python peuvent traiter les taches en
  parallele.

## Installation et execution locale

Prerequis pour Windows 11:

- Docker Desktop
- Docker Compose plugin
- Ports libres: `80`, `8080`, `8081`, `5432`, `5672`, `15672`

Lancer l'application en local:

```bash
docker compose up --build
```

Tester la creation d'une tache:

```bash
curl -X POST http://localhost/node/tasks ^
  -H "Content-Type: application/json" ^
  -d "{\"description\":\"Preparer la demo Module 321\"}"
```

Lister les taches:

```bash
curl http://localhost/node/tasks
```

Arreter l'application:

```bash
docker compose down
```

## Execution Docker Swarm

Le fichier Swarm est `docker-stack.yml`.

Initialiser le manager:

```bash
docker swarm init
```

Construire les images localement sur le manager:

```bash
docker compose build
```

Deployer la stack:

```bash
docker stack deploy -c docker-stack.yml module321
```

Verifier les services et replicas:

```bash
docker stack services module321
docker service ls
```

Supprimer la stack:

```bash
docker stack rm module321
```

Quitter le Swarm si necessaire:

```bash
docker swarm leave --force
```

## Procedure de test pour l'evaluation

### Test rapide avec Docker Compose

Cette procedure permet de tester toute l'application sur une seule machine
Windows 11 avec Docker Desktop.

1. Ouvrir Docker Desktop.
2. Ouvrir un terminal dans le dossier du projet.
3. Lancer:

```bash
docker compose up --build -d
```

4. Verifier que les conteneurs sont actifs:

```bash
docker compose ps
```

5. Tester les URLs:

- Node Swagger UI: `http://localhost/node/api-docs`
- Python Swagger UI: `http://localhost/python/docs`
- Traefik Dashboard: `http://localhost:8080/dashboard/`
- RabbitMQ Management UI: `http://localhost:15672` (`guest` / `guest`)

6. Tester le flux RabbitMQ complet:

```bash
curl -X POST http://localhost/node/tasks ^
  -H "Content-Type: application/json" ^
  -d "{\"description\":\"Test evaluation Module 321\"}"
```

7. Attendre quelques secondes, puis verifier que le statut passe a `done`:

```bash
curl http://localhost/node/tasks
curl http://localhost/python/processed-tasks
```

Si la tache apparait avec le statut `done`, alors la communication REST,
RabbitMQ, PostgreSQL et Traefik fonctionnent correctement.

### Test avec Docker Swarm sur VM

Sur une infrastructure avec plusieurs VM Docker:

1. Lancer `docker swarm init` sur la VM manager.
2. Lancer la commande `docker swarm join ...` sur chaque VM worker.
3. Construire les images sur le manager:

```bash
docker compose build
```

4. Si les workers sont sur d'autres machines, distribuer les images avec un
   registre Docker ou les reconstruire/puller sur chaque VM.
5. Deployer la stack depuis le manager:

```bash
docker stack deploy -c docker-stack.yml module321
```

6. Verifier les replicas:

```bash
docker service ls
docker stack services module321
```

7. Tester les memes URLs avec l'adresse IP du manager:

- `http://<IP_MANAGER>/node/api-docs`
- `http://<IP_MANAGER>/python/docs`
- `http://<IP_MANAGER>:8080/dashboard/`
- `http://<IP_MANAGER>:15672`
- `http://<IP_MANAGER>:8081` pour Swarm Visualizer

## Replication Swarm

Dans `docker-stack.yml`:

- `service-node`: 3 replicas
- `service-python`: 3 replicas
- `rabbitmq`: 1 replica
- `postgres`: 1 replica
- `traefik`: 1 replica sur le manager
- `visualizer`: 1 replica sur le manager

Les deux microservices applicatifs ont donc plusieurs replicas.

## Configuration minimale des VM

Configuration recommandee pour chaque VM Docker:

- 2 vCPU
- 2 Go RAM minimum, 4 Go recommandes
- 10 Go d'espace disque libre
- Ubuntu Server 22.04 ou VM Linux compatible Docker
- Docker Engine 20.x ou plus recent
- Acces reseau entre les VM

Environnement d'evaluation vise:

- Windows 11
- Intel i7
- 30 Go RAM
- Oracle VirtualBox

Procedure multi-VM:

1. Creer une VM manager et au moins une VM worker.
2. Installer Docker sur chaque VM.
3. Lancer `docker swarm init` sur le manager.
4. Copier la commande `docker swarm join` affichee par Docker.
5. Executer cette commande sur chaque worker.
6. Construire ou distribuer les images `module321-service-node:latest` et
   `module321-service-python:latest`.
7. Lancer `docker stack deploy -c docker-stack.yml module321` depuis le manager.
8. Verifier le deploiement avec `docker service ls`.

## URLs

Via Traefik:

- API Gateway: `http://localhost`
- Node Swagger UI: `http://localhost/node/api-docs`
- Python Swagger UI: `http://localhost/python/docs`
- Node API: `http://localhost/node/tasks`
- Python API: `http://localhost/python/processed-tasks`
- Traefik Dashboard: `http://localhost:8080`
- RabbitMQ Management UI: `http://localhost:15672` (`guest` / `guest`)
- Swarm Visualizer: `http://localhost:8081`

Acces direct utile en local:

- PostgreSQL: `localhost:5432`
- RabbitMQ AMQP: `localhost:5672`

## Livrables

Le projet peut etre rendu sous forme d'archive ZIP ou de depot Git. Le depot
doit etre public ou partage avec `vgepsic`.
