cmake_minimum_required(VERSION 3.22)
# The firmware's version: the release's (POCKON_VERSION, set by .github/workflows/release.yml from the tag), or on a
# computer the next one in development: after the tag v0.2.0 it is 0.2.1-dev. Development stays ahead of the latest
# release (no update is offered to it) and behind the next (0.2.1 is). Without git or tags: 0.0.0-dev.
if(DEFINED ENV{POCKON_VERSION})
  set(PROJECT_VER "$ENV{POCKON_VERSION}")
else()
  execute_process(COMMAND git describe --tags --abbrev=0 --match "v[0-9]*.[0-9]*.[0-9]*"
                  WORKING_DIRECTORY ${CMAKE_CURRENT_LIST_DIR} OUTPUT_VARIABLE last_tag ERROR_QUIET
                  OUTPUT_STRIP_TRAILING_WHITESPACE)
  if(last_tag MATCHES "^v([0-9]+)\\.([0-9]+)\\.([0-9]+)$")
    math(EXPR next_patch "${CMAKE_MATCH_3} + 1")
    set(PROJECT_VER "${CMAKE_MATCH_1}.${CMAKE_MATCH_2}.${next_patch}-dev")
  else()
    set(PROJECT_VER "0.0.0-dev")
  endif()
  # A new tag changes the version: configure again when git's tags change.
  set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS ${CMAKE_CURRENT_LIST_DIR}/../../.git/refs/tags)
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
