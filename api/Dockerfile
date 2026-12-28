FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /source

# Restored first, so the packages are downloaded again only when the project file changes.
COPY src/InvoiceInbox.Api/InvoiceInbox.Api.csproj src/InvoiceInbox.Api/
RUN dotnet restore src/InvoiceInbox.Api/InvoiceInbox.Api.csproj

COPY src/ src/
RUN dotnet publish src/InvoiceInbox.Api/InvoiceInbox.Api.csproj --no-restore -c Release -o /app

FROM mcr.microsoft.com/dotnet/aspnet:11.0
WORKDIR /app

# A new volume takes the owner of the folder it is mounted on, so the app user can write to it.
RUN mkdir -p /data/files && chown $APP_UID /data/files
RUN mkdir -p /home/app/.aspnet/DataProtection-Keys && chown -R $APP_UID /home/app/.aspnet

COPY --from=build /app .

USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["dotnet", "InvoiceInbox.Api.dll"]
