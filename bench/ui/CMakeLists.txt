cmake_minimum_required(VERSION 3.22)
# The firmware's version: the release's (POCKON_VERSION, set by .github/workflows/release.yml from the tag), or
# 0.0.0-dev on a computer, so a gadget with a build of your own is always offered the latest release.
if(DEFINED ENV{POCKON_VERSION})
  set(PROJECT_VER "$ENV{POCKON_VERSION}")
else()
  set(PROJECT_VER "0.0.0-dev")
endif()
# Debug or release (docs/debug.md). A build on a computer is a debug build: the USB console drives the gadget (taps,
# screenshots). The releases (release.yml sets POCKON_BUILD=release) leave the console out: no one with a cable
# controls a gadget a person uses, and the code and RAM go back. Change it with a clean build (idf.py fullclean).
if("$ENV{POCKON_BUILD}" STREQUAL "release")
  set(POCKON_DEBUG 0)
elseif("$ENV{POCKON_BUILD}" STREQUAL "" OR "$ENV{POCKON_BUILD}" STREQUAL "debug")
  set(POCKON_DEBUG 1)
else()
  message(FATAL_ERROR "POCKON_BUILD is \"$ENV{POCKON_BUILD}\": use debug or release")
endif()
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
idf_build_set_property(COMPILE_DEFINITIONS "POCKON_DEBUG=${POCKON_DEBUG}" APPEND)
project(pockon_ui)
