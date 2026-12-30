#!/bin/bash
# Install this file as /usr/local/sbin/update-hcid-home (root:root, 0755).
set -Eeuo pipefail
root=/srv/hcid-home
data=$root/data
service=hcid-home.service
branch=2026-admin
health=http://127.0.0.1:4200/api/health
stage=
stopped=0
started=0

die() { echo "중단: $*" >&2; exit 1; }
# Git and npm always run without root privileges, including during recovery.
checkout() {
  if (( EUID == 0 )); then
    sudo -H -u "$owner" -- "$@"
  else
    "$@"
  fi
}
healthy() {
  systemctl is-active --quiet "$service" &&
    curl -fsS --max-time 3 "$health" 2>/dev/null | grep -qx '{"status":"ok"}'
}
wait_ready() {
  local i
  for i in {1..20}; do
    if healthy; then return 0; fi
    sleep 1
  done
  return 1
}

rollback() {
  echo "업데이트 실패. 이전 버전 복구 중 ($old)." >&2
  sudo systemctl stop "$service" || return 1
  if (( started )); then
    # Preserve any writes or migration output from the failed release.
    sudo cp -a "$backup/data" "$backup/restore" || return 1
    sudo mv "$data" "$backup/failed-data" || return 1
    sudo mv "$backup/restore" "$data" || return 1
  fi
  if [[ -d $stage/old-modules ]]; then
    if [[ -d node_modules ]]; then checkout mv node_modules "$stage/failed-modules" || return 1; fi
    checkout mv "$stage/old-modules" node_modules || return 1
  fi
  local current
  current=$(checkout git rev-parse HEAD) || return 1
  if [[ $current == "$target" ]]; then
    checkout git reset --keep "$old" || return 1
  elif [[ $current != "$old" ]]; then
    return 1
  fi
  sudo systemctl start "$service" && wait_ready || return 1
  echo "이전 버전 복구 완료." >&2
}
finish() {
  local result=$?
  trap - EXIT
  trap '' INT TERM HUP
  if (( stopped )); then
    if ! rollback; then
      echo "자동 복구 실패. 백업 $backup 및 작업 폴더 $stage 확인 필요." >&2
      exit 1
    fi
  fi
  if [[ -n $stage ]]; then checkout rm -rf -- "$stage"; fi
  exit "$result"
}

main() {
  [[ $# == 0 || ( $# == 1 && $1 == --check ) ]] || die '사용법: sudo update-hcid-home [--check]'
  umask 022
  local app service_user
  app=$(systemctl show "$service" -p WorkingDirectory --value)
  service_user=$(systemctl show "$service" -p User --value)
  [[ $app == /* && -n $service_user && $service_user != root ]] || die 'systemd WorkingDirectory와 User를 확인하세요.'
  cd -- "$app"
  [[ -d .git && ! -L .git ]] || die 'Git 저장소를 확인하세요.'
  owner=$(stat -c %U .git)
  [[ $(id -u "$owner") != 0 && $owner != UNKNOWN ]] || die '일반 계정 소유의 Git 저장소가 필요합니다.'
  sudo -H -u "$service_user" -- test -r "$data/hcid.sqlite" || die '서비스 계정이 DB를 읽을 수 없습니다.'
  echo "서비스 $service_user / 저장소 $app ($owner)"
  [[ $(checkout git rev-parse --show-toplevel) == "$app" ]] || die '저장소 경로 불일치'
  exec 9<.git
  flock -n 9 || die '이미 업데이트 중입니다.'
  [[ $(checkout git branch --show-current) == "$branch" ]] || die "$branch 브랜치에서 실행하세요."
  local changes
  changes=$(checkout git status --porcelain --untracked-files=normal)
  [[ -z $changes ]] || die '서버 저장소에 미커밋 변경이 있습니다.'
  [[ -d node_modules && ! -L node_modules ]] || die '기존 node_modules를 확인하세요.'
  local envline
  envline=$(systemctl show "$service" -p Environment --value)
  [[ " $envline " == *" HCID_DATA_DIR=$data "* ]] || die 'systemd 데이터 경로 불일치'
  [[ ! -L .env ]] || die "외부 .env 링크를 확인하세요."
  healthy || die '업데이트 전 서비스 상태를 확인하세요.'
  sudo -v
  sudo test -s "$data/hcid.sqlite" && sudo test ! -L "$data" && sudo test ! -L "$data/hcid.sqlite" || die '운영 DB 경로를 확인하세요.'
  old=$(checkout git rev-parse HEAD)
  checkout git fetch origin "$branch"
  target=$(checkout git rev-parse --verify 'FETCH_HEAD^{commit}')
  checkout git merge-base --is-ancestor "$old" "$target" || die 'fast-forward가 불가능합니다.'
  if [[ $old == "$target" ]]; then echo "이미 최신 버전입니다. $old"; return; fi
  checkout git log --oneline "$old..$target"
  # The checkout and running dependencies remain untouched during testing.
  stage=$(checkout mktemp -d "$app/.git/update.XXXXXXXX")
  trap finish EXIT
  trap 'exit 1' INT TERM HUP
  checkout git archive "$target" | checkout tar -x -C "$stage"
  (
    cd "$stage"
    unset NODE_ENV HCID_DATA_DIR
    checkout npm ci --no-audit --no-fund
    checkout npm test
  )
  if [[ ${1:-} == --check ]]; then echo "사전 점검 완료. $target"; return; fi
  changes=$(checkout git status --porcelain)
  [[ $(checkout git branch --show-current) == "$branch" && $(checkout git rev-parse HEAD) == "$old" && -z $changes ]] || die '점검 중 저장소가 변경되었습니다.'
  sudo -v
  backup=$root/backups/$(date -u +%Y%m%dT%H%M%SZ)-${old:0:10}
  sudo mkdir -p "$root/backups"
  sudo mkdir -m 700 "$backup"
  printf '%s\n' "$old" | sudo tee "$backup/commit" >/dev/null
  echo "백업 위치 $backup"
  stopped=1
  sudo systemctl stop "$service"
  sudo cp -a "$data" "$backup/data"
  sudo cmp "$data/hcid.sqlite" "$backup/data/hcid.sqlite"
  if [[ -e .env ]]; then sudo cp -a .env "$backup/.env"; fi
  checkout git merge --ff-only "$target"
  [[ $(checkout git rev-parse HEAD) == "$target" ]] || die "배포 커밋 불일치"
  checkout mv node_modules "$stage/old-modules"
  checkout mv "$stage/node_modules" node_modules
  started=1
  sudo systemctl start "$service"
  wait_ready || die '새 버전이 정상 응답하지 않습니다.'
  stopped=0
  echo "업데이트 완료. $target"
  systemctl status "$service" --no-pager --lines=0
}
main "$@"
