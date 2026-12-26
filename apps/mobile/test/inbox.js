/* global http, json, EMAIL, output */
const inbox = http.get('http://127.0.0.1:8332/_dev/inbox')
const letter = json(inbox.body).messages.find((message) => message.to === EMAIL)
output.code = letter.subject.match(/^\d{6}/)[0]
