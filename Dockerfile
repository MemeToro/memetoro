# Hourly MemeToro window: Node produces the proposal, Foundry publishes on-chain.
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git \
  && rm -rf /var/lib/apt/lists/*

ENV PATH="/root/.foundry/bin:${PATH}"
RUN curl -L https://foundry.paradigm.xyz | bash \
  && /root/.foundry/bin/foundryup

WORKDIR /app
COPY . .

# Submodule contents are copied when present; otherwise fetch forge-std.
RUN if [ ! -f contracts/lib/forge-std/src/Script.sol ]; then \
      rm -rf contracts/lib/forge-std \
      && git clone --depth 1 https://github.com/foundry-rs/forge-std contracts/lib/forge-std \
      && rm -rf contracts/lib/forge-std/.git; \
    fi \
  && cd contracts && forge build

# Railway cron must exit when finished.
CMD ["node", "agent/run-hourly.mjs"]
