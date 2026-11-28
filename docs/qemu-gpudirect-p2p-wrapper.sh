#!/bin/bash
#
# QEMU Wrapper Script for NVIDIA GPU P2P (GPUDirect) Support
# Source: "Enabling GPUDirect P2P in OpenStack VMs" (Dec 17 2025)
# Purpose: Inject x-nv-gpudirect-clique into QEMU passthrough GPU devices so
#          VMs get the same GPU-to-GPU P2P bandwidth/latency as bare metal.
#
# Reported gains: up to 137% higher bidirectional bandwidth, 97% lower
# GPU-to-GPU latency in OpenStack VMs.
#
# How it works:
# 1. Intercepts all QEMU calls from libvirt/Nova
# 2. Scans for GPU passthrough devices (-device vfio-pci)
# 3. Injects x-nv-gpudirect-clique parameter based on PCIe topology
# 4. Executes the real QEMU with modified arguments

REAL_QEMU="/usr/bin/qemu-system-x86_64.real"
LOG_FILE="/var/log/qemu-p2p-wrapper.log"
ENABLE_LOGGING="${QEMU_P2P_WRAPPER_LOG:-0}"

# ============================================================
# GPU CLIQUE MAPPING - CUSTOMIZE THIS FOR YOUR HARDWARE
# ============================================================
# Run `nvidia-smi topo -p2p r` to find your GPU PCIe addresses
# GPUs that show "OK" for P2P should share the same clique ID
# GPUs showing "NS" need different cliques or shouldn't use P2P.
declare -A GPU_CLIQUE_MAP=(
    ["0000:05:00.0"]="0"
    ["0000:06:00.0"]="0"
    ["0000:76:00.0"]="0"
    ["0000:77:00.0"]="0"
    ["0000:85:00.0"]="0"
    ["0000:86:00.0"]="0"
    ["0000:f4:00.0"]="0"
    ["0000:f5:00.0"]="0"
)

# ============================================================
# HELPER FUNCTIONS
# ============================================================
log_message() {
    if [[ "$ENABLE_LOGGING" == "1" ]]; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1" >> "$LOG_FILE"
    fi
}

get_clique_id() {
    local pcie_addr="$1"
    if [[ ! "$pcie_addr" =~ ^0000: ]]; then
        pcie_addr="0000:$pcie_addr"
    fi
    if [[ -v GPU_CLIQUE_MAP["$pcie_addr"] ]]; then
        echo "${GPU_CLIQUE_MAP[$pcie_addr]}"
    else
        echo ""
    fi
}

modify_vfio_device() {
    local device_json="$1"
    if [[ "$device_json" =~ \"driver\":\"vfio-pci\" ]]; then
        if [[ "$device_json" =~ \"host\":\"([0-9a-fA-F:\.]+)\" ]]; then
            local pcie_addr="${BASH_REMATCH[1]}"
            local clique_id=$(get_clique_id "$pcie_addr")
            if [[ -n "$clique_id" ]]; then
                log_message "Found GPU at $pcie_addr -> clique $clique_id"
                if [[ ! "$device_json" =~ x-nv-gpudirect-clique ]]; then
                    device_json="${device_json%\}}},\"x-nv-gpudirect-clique\":$clique_id}"
                    log_message "Modified device JSON: $device_json"
                fi
            else
                log_message "GPU at $pcie_addr not in clique map, skipping"
            fi
        fi
    fi
    echo "$device_json"
}

# ============================================================
# MAIN: Parse arguments and inject clique parameters
# ============================================================
log_message "=== QEMU P2P Wrapper started ==="
log_message "Original args: $*"

new_args=()

while [[ $# -gt 0 ]]; do
    arg="$1"
    case "$arg" in
        -device)
            shift
            if [[ $# -gt 0 ]]; then
                device_spec="$1"
                if [[ "$device_spec" =~ ^\{.*\}$ ]]; then
                    modified_spec=$(modify_vfio_device "$device_spec")
                    new_args+=("-device" "$modified_spec")
                else
                    new_args+=("-device" "$modified_spec")
                fi
            else
                new_args+=("-device")
            fi
            ;;
        *)
            new_args+=("$arg")
            ;;
    esac
    shift
done

log_message "Modified args: ${new_args[*]}"
log_message "Executing: $REAL_QEMU ${new_args[*]}"

exec "$REAL_QEMU" "${new_args[@]}"
