# VIA on the Terra-maintained base image, for a Terra GCE runtime. Build from the repo root:
#   docker build --platform linux/amd64 -f deploy/terra/Dockerfile \
#     --build-arg VIA_IMAGE=ghcr.io/broadinstitute/via:<sha> .
#
# The base provides the runtime contract (the rstudio and welder-user users, RSTUDIO_HOME, the
# folders Leonardo's init script touches) and an /init that runs /etc/terra/app-start.sh as rstudio.
# This image adds only Java, the VIA jar and app-start.sh. Pass --build-arg BASE=<image> to use a
# different base version.
ARG BASE=us.gcr.io/broad-dsp-gcr-public/terra-app:test-ctm-749-f79704c
ARG VIA_IMAGE=ghcr.io/broadinstitute/via:latest
FROM ${VIA_IMAGE} AS via

FROM ${BASE}
# The base has no Java.
RUN mkdir -p /opt/via \
 && if ! command -v java >/dev/null; then \
      apt-get update && apt-get install -y --no-install-recommends openjdk-21-jre-headless \
      && rm -rf /var/lib/apt/lists/*; \
    fi

COPY --from=via /app/app.jar /opt/via/app.jar
COPY deploy/terra/app-start.sh /etc/terra/app-start.sh
RUN chmod +x /etc/terra/app-start.sh
