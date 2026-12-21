# Packs a Rust plugin (bench/rust) into an ELF the Espressif loader accepts, with the same link options as the
# C plugin. Usage: idf.py -B build-<name> -DRUST_LIB=<path to the .a> build
cmake_minimum_required(VERSION 3.22)
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
set(COMPONENTS main)
project(plugin_rust)
# -z notext: Xtensa LLVM marks the literals (where the addresses live) as read-only, and GCC with -fPIC does not.
# The loader copies the plugin to PSRAM and fixes the addresses there, so there is no read-only text to protect.
set(ELF_LIBS ${RUST_LIB} -Wl,-z,notext)
include(elf_loader)
project_elf(plugin_rust)
